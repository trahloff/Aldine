/** TeX's alignments: which are tables, their header cells and the cells that span. */
const { STROKES } = require('./mathchars.js');
const { argumentsFrom, letters, plain, withoutComment, CAPTION_WORDS } = require('./source.js');
const { utf8 } = require('./record.js');
const { baseName } = require('./fonts.js');
const { mathml } = require('./mathml.js');
const { inPageOrder, isText, isImage, isInline, firstText, lastText, block, leaf, piecesOf, wordsOf, textOf, each } = require('./elements.js');
const { append, maxOf, minOf, replace } = require('./lists.js');
const { areMarks, dropEmptyColumns, areStatements, areLabelled, statements, picturesIn } = require('./notables.js');

const isRule = (p) => p.kind === 'R';
const shows = (p) => isText(p) || isImage(p) || !!p.isSketch;
/** A value with its error: 0.70 ± 0.06. */
const MEASURED = /^[−-]?\d[\d.,]*\s*±\s*\d[\d.,]*$/;
/** More rows above the first rule than this are no header. */
const MAX_HEAD = 4;

/** Environments whose rows are typed one after the other, with the arguments before the first cell. */
const TYPED_ROWS = [
  [/^Nice[A-Za-z]*\*?$/, /^(?:\s*(?:\[[^\]]*\]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}))+/],
  [/^(?:tabular|array)$/, /^\s*(?:(?:\[[^\]]*\])\s*)?\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/],
  [/^(?:tabular\*|tabular[xy])$/, /^\s*\{[^{}]*\}\s*(?:(?:\[[^\]]*\])\s*)?\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/],
];
/** The rows of an alignment as they are typed between two lines of the source, each a list of its cells: LuaTeX tells no more of a place. */
function typedRows(builder, node, end) {
  const { source } = builder;
  const event = (t) => builder.event(t);
  // the paragraph TeX begins in a table goes on behind it, and is around the rows
  let around = null;
  for (let t = node.from; t > 0 && t > node.from - 40 && !around; t--) {
    const x = builder.tree.at[t];
    if (event(t)?.code === 'V' && x?.kind === 'V' && x.from === t && x.to >= node.to) around = x;
  }
  const [, heads] = TYPED_ROWS.find(([is]) => is.test(around?.text || '')) || [];
  if (!heads) return [];
  let body = event(around.to) && source.inEnvironment(around.event, event(around.to), around.text);
  if (!body && heads === TYPED_ROWS[0][1]) {
    const lines = source.lines(node.event.file);
    // TeX has read a line or two when the alignment begins
    let from = node.event.line;
    while (from > node.event.line - 4 && !/\\begin\s*\{Nice/.test(lines[from] || '')) from--;
    const typed = lines.slice(Math.max(1, from), (end?.line ?? node.event.line) + 3).map(withoutComment).join('\n');
    [, body] = /\\begin\s*\{Nice[A-Za-z]*\*?\}([\s\S]*?)\\end\s*\{Nice/.exec(typed) || [];
  }
  if (!body) return [];
  const rows = [['']];
  let depth = 0;
  for (const part of body.split('\n').map(withoutComment).join('\n').replace(/\\end\s*\{[^{}]*\}?$/, '').replace(heads, '').match(/\\\\\*?(?:\[[^\]]*\])?|\\(?:begin|end)(?![A-Za-z])|\\[A-Za-z]+|\\.|[{}&]|[^\\{}&]+/gs) || []) {
    if (part === '{' || part === '\\begin') depth++;
    else if (part === '}' || part === '\\end') depth--;
    if (!depth && /^\\\\/.test(part)) rows.push(['']);
    else if (!depth && part === '&') rows.at(-1).push('');
    else rows.at(-1)[rows.at(-1).length - 1] += part;
  }
  return rows.filter((r, i) => i < rows.length - 1 || r.join('').trim());
}

/** What stands before a row's first cell. */
const LINES = /^(?:\s*\\(?:CodeBefore[\s\S]*?\\Body|(?:c?midrule|cline|specialrule|addlinespace)\s*(?:\([^()]*\)|\[[^\]]*\])*(?:\{[^{}]*\})*|label\s*\{[^{}]*\}|(?:[A-Za-z]*rule|[hH]line)(?![A-Za-z])))+/;
/** What is typed in a cell, by its row and column, when the source has as many rows with as many cells. */
function typedByCount(builder, cell) {
  const row = cell.up;
  const table = row?.up;
  if (table?.kind !== 'A') return '';
  // the package has rows of its own at the ends, and a line alone is typed as one
  table.filled ??= table.seq.filter((x) => x.kind === 'R' && builder.under(x).some(shows));
  table.typed ??= typedRows(builder, table, builder.event(table.to)).map((r) => r.map((c) => c.replace(LINES, '').trim())).filter((r) => r.some(Boolean));
  if (table.typed.length !== table.filled.length) return '';
  const cells = row.seq.filter((x) => x.kind === 'C');
  const typed = table.typed[table.filled.indexOf(row)];
  return typed?.length === cells.length || /^Nice/.test(table.up?.text || '') ? typed?.[cells.indexOf(cell)] || '' : '';
}

/** The source of a cell. TeX has read the first command in it when it begins the cell. */
const sourceOf = (builder, node) => (!node.event.column ? typedByCount(builder, node) : builder.source.before(node.event, 14) + builder.source.between(node.event, builder.event(node.to) || node.event).slice(1));

/** What a cell shows of itself: the words of a \footnote in it are read behind it, and make no name of 7.5 kJ. */
function withoutNotes(builder, cell) {
  const inNote = new Set();
  const visit = (n) => {
    const collected = builder.collected(n);
    for (const x of n.seq) {
      if (!x?.seq) continue;
      if (collected.has(x) || (x.kind === 'I' && x.event?.arg !== 255)) for (const p of builder.under(x)) inNote.add(p); else visit(x);
    }
  };
  if (cell.seq.some((x) => x?.kind === 'P' || x?.kind === 'I' || x?.kind === 'V')) visit(cell);
  const pieces = builder.under(cell);
  return inNote.size ? pieces.filter((p) => !inNote.has(p)) : pieces;
}

/** The rows of the first argument of a \multirow in a cell, below zero when it reaches up; 1 without one. */
function rowsSpanned(builder, cell) {
  let rows = 1;
  const visit = (node, depth) => {
    for (const x of node.seq) {
      if (typeof x !== 'object') continue;
      if (x.kind === 'X') {
        if (/^MR\b/.test(x.event.text)) rows = parseInt(builder.source.argumentsOf(x.event)?.braces[0], 10) || 1;
      } else if (depth < 4 && x.kind !== 'A') visit(x, depth + 1);
    }
  };
  visit(cell, 0);
  // makecell calls it by a name of its own
  if (rows === 1) rows = parseInt(/\\multirow(?:cell|thead)\s*\{\s*(-?\d+)/.exec(sourceOf(builder, cell))?.[1], 10) || 1;
  return rows;
}

/** Whether a row is a name and what it is for all columns: Machine | <- Mill A -> */
const isTitle = (r) => { const filled = r.cells.filter((c) => c.pieces.some(shows)); return filled.length === 2 && filled[0].column === 0 && filled[1].columns > 1; };

/** The source of a cell from its begin. TeX has read the first command when it begins the cell, and one of the author's own with all its arguments. */
function typedIn(builder, node) {
  if (!node.event.column) return typedByCount(builder, node);
  let around = node.up;
  while (around && around.kind !== 'C') around = around.up;
  // what a command in a cell sets as a table has the place of that command
  const before = around ? builder.source.before(node.event, 8) : builder.source.before(node.event, 200).split(/&|\\\\|\\(?:[a-z]*rule|hline)(?![A-Za-z])/).at(-1);
  return before + builder.source.between(node.event, builder.event(node.to) || node.event).slice(1);
}

/** A typing error is no table of thousands of columns. */
const MAX_BLOCK = 100;
/** The rows and columns a \Block of nicematrix in a cell takes, which TeX sees as so many cells of their own; null without one. */
function blockSpans(builder, node) {
  const { source } = builder;
  const text = typedIn(builder, node);
  const [, name, given] = /^[^\\]{0,20}\\([A-Za-z]+)\s*((?:\{[^{}]*\}\s*)*)/.exec(text) || [];
  // a command of the author's own may stand for it, its sizes in the first arguments
  const own = name && name !== 'Block' && /\\Block/.test(source.bodyOf(name)) ? source.bodyOf(name).replace(/#(\d)/g, (_, n) => given.match(/\{[^{}]*\}/g)?.[n - 1]?.slice(1, -1) ?? '') : text;
  const [, rows, columns] = /^[^\\]{0,20}\\Block\s*(?:\[[^\]]*\]\s*)*\{\s*(\d+)\s*-\s*(\d+)\s*\}/.exec(own) || [];
  return rows ? { rows: Math.max(1, Number(rows)), columns: Math.max(1, Number(columns)) } : null;
}

/** Joins the cells of a row that a \Block covers, when nothing stands in them. */
function joinBlocks(builder, cells) {
  for (let i = 0; i < cells.length; i++) {
    const spans = blockSpans(builder, cells[i].node);
    if (!spans) continue;
    cells[i].rows = spans.rows;
    const covered = cells.slice(i + 1, i + spans.columns);
    // a row may end before the last of them
    if (covered.some((c) => c.columns > 1 || c.pieces.some(shows))) continue;
    cells[i].columns = Math.min(spans.columns, MAX_BLOCK);
    cells.splice(i + 1, covered.length);
  }
}

/** nicematrix sets the two names in a cell cut by \diagbox when the table is done, each in a box of its own: they go into their cell. */
function fillCutCell(builder, node, cell) {
  if (builder.under(cell).some(shows)) return;
  const text = typedIn(builder, cell);
  const at = /\\diagbox\s*(?=\{)/.exec(text);
  if (!at) return;
  const names = argumentsFrom(text, at.index + at[0].length, 2).braces.map((x) => letters(plain(utf8(x || '')))).filter(Boolean);
  const boxes = [];
  const visit = (n) => {
    for (const x of [...n.seq]) {
      if (!x.seq || x.to < node.to || x === node) continue;
      if (x.kind === 'V' && x.text === 'minipage') boxes.push({ up: n, x, name: letters(wordsOf(builder.under(x))) });
      else visit(x);
    }
  };
  let around = node.up;
  while (around?.up && around.kind !== 'P' && around.kind !== 'V') around = around.up;
  if (around) visit(around);
  const found = names.map((name) => { const n = boxes.findIndex((b) => b.name === name); return n < 0 ? null : boxes.splice(n, 1)[0]; });
  if (!found.length || !found.every(Boolean)) return;
  for (const { up, x } of found) {
    up.seq.splice(up.seq.indexOf(x), 1);
    cell.seq.push(x);
    x.up = cell;
  }
}

/** The elements of a cell, made once. */
function contents(builder, cell) {
  if (cell.kids) return cell.kids;
  cell.kids = builder.blocks(builder.parts(cell.node)).filter((x) => !x.item);
  // the rules for rows look at how the words of a cell begin and end
  each(cell.kids, (x) => { if (x.role === 'Formula' && !x.display) for (const k of x.kids) if (k.pieces) k.pieces = inPageOrder(k.pieces); });
  return cell.kids;
}

/** How many lines nicematrix draws across a table when it is done, for hlines and hvlines. */
function linesAcross(builder, node) {
  // the environment may end before the paragraph that begins in it
  let around = node.up;
  while (around?.up && !(around.kind === 'P' || (around.kind === 'V' && /^Nice/.test(around.text)))) around = around.up;
  const words = builder.under(node).filter((p) => isText(p) && p.px !== undefined);
  if (!around || !words.length) return 0;
  const [left, right, bottom, top] = [minOf(words.map((p) => p.px)), maxOf(words.map((p) => p.px2 ?? p.px)), minOf(words.map((p) => p.py)), maxOf(words.map((p) => p.py))];
  return builder.under(around).filter(({ box: [x0, y0, x1, y1] = [] }) => y1 - y0 < 2 && x0 < left && x1 > right && y0 > bottom && y1 < top).length;
}

/** Whether the lines of a row without words, by \cline or \cmidrule, go below all of `above`: from the first column over all that has something in it. */
function isBelowAll(row, above) {
  let from = 0;
  let to = -1;
  // LuaTeX does not tell of the empty cells the lines leave out: they have to begin where the words do
  const words = (above?.cells || []).flatMap((c) => c.pieces).filter((p) => isText(p) && p.px !== undefined);
  const left = minOf(words.map((p) => p.px)) + 1;
  for (const c of row) {
    const line = c.pieces.some((p) => isRule(p) && p.box && p.box[3] - p.box[1] < 2 && (to >= 0 || p.box[0] <= left || p.stream !== words[0]?.stream));
    if (line && to < 0) { from = c.column; to = c.column; }
    if (line && to === c.column) to += c.columns;
  }
  return to > 1 && from === 0 && (above?.cells || []).every((c) => c.column < to || !c.pieces.some(shows));
}

/** The columns under which a row without words draws its lines, by \\cline or \\hhline, as "0 1 2"; '' for none. */
function columnsRuled(row) {
  return row.flatMap((c) => (c.pieces.some((p) => isRule(p) && p.box && p.box[2] - p.box[0] > 4 && p.box[3] - p.box[1] < 2) ? Array.from({ length: c.columns }, (_, i) => c.column + i) : [])).join(' ');
}

/**
 * Makes one cell of a column that has no lines between rows which all other
 * columns part by them, \\hhline{---~}: what stands there belongs to all of the
 * rows. Only where the rows say so too: one of them has something there, or
 * the first and the last have nothing, as what is set in the middle leaves them.
 */
function joinUnruled(grid) {
  for (let from = 0; from < grid.length - 1; from++) {
    const lines = grid[from + 1].under;
    let to = from + 1;
    while (lines && grid[to + 1]?.under === lines) to++;
    if (!lines) continue;
    const ruled = new Set(lines.split(' ').map(Number));
    const rows = grid.slice(from, to + 1);
    const columns = rows[0].cells.map((c) => c.column).filter((n) => !ruled.has(n));
    if (ruled.has(0)) for (const n of columns) {
      const cells = rows.map((r) => r.cells.find((c) => c.column === n && c.columns === 1 && c.rows === 1));
      const filled = cells.filter((c) => c?.pieces.some(shows));
      if (cells.includes(undefined) || !filled.length || !(filled.length === 1 || (rows.length > 2 && !cells[0].pieces.some(shows) && !cells.at(-1).pieces.some(shows)))) continue;
      const whole = { ...filled[0], rows: rows.length, node: { ...filled[0].node, seq: filled.flatMap((c) => c.node.seq) }, pieces: filled.flatMap((c) => c.pieces) };
      rows.forEach((r, i) => r.cells.splice(r.cells.indexOf(cells[i]), 1, ...(i ? [] : [whole])));
    }
    from = to;
  }
}

/** A caption typed by hand in a row of its own, "Table 2: Sacks of each mill": a name, a number and more words. */
const TYPED_CAPTION = /^\s*(?:table|tab\.|tabelle|tableau|tabla|cuadro|tabela|tabella)\s*(?:[A-Z]\.?)?(?:\d+(?:\.\d+)*|[IVXL]+)\s*[.:–—-]\s*[^\s\d].*\p{L}{3}/iu;
/** Whether the only words of a row are its table's caption; xltabular reads all of the table at one place, so that only the words tell. */
function isCaptionRow(builder, x, cell, columns) {
  if (x.role === 'Caption') return true;
  const words = letters(textOf(x));
  const call = x.role === 'P' && cell.columns === columns && CAPTION_WORDS.test(textOf(x))
    && builder.captions.find(({ args }) => { const said = builder.source.lettersOf(args?.braces.at(-1) || ''); return said.length > 3 && words.endsWith(said); });
  if (call) Object.assign(x, { role: 'Caption', caption: call.moment });
  return !!call;
}
/** Whether a row above all others, or below them, is a caption typed by hand over the whole width; none where the float has another. */
function isTypedCaptionRow(builder, x, cell, columns) {
  if (columns < 2 || x?.role !== 'P' || cell.column || cell.columns !== columns || !TYPED_CAPTION.test(textOf(x)) || (builder.float?.node && builder.captionsIn(builder.float.node).length)) return false;
  Object.assign(x, { role: 'Caption', caption: cell.node.from });
  return true;
}

/**
 * What an alignment holds, in order: { cells: [{ node, column, columns, rows, pieces }] }
 * for a row, { parts } for what stands between rows. `head`: the rows above
 * the first rule after a row, 0 without rules.
 */
function readRows(builder, node) {
  const out = [];
  let rules = 0;
  let head = -1;
  let ruled = false;
  // a line over the whole width, which a line under some columns is not
  let closed = false;
  // the columns with a line above the next row, where not all have one
  let under = null;
  // how many lines over the whole width stand above the next row
  let lines = 0;
  let count = 0;
  // its tables are made in a box, outside their environment
  const isNice = builder.source.uses('nicematrix');
  for (const x of node.seq) {
    if (typeof x === 'number') {
      const pieces = builder.made(x);
      if (pieces.some(isRule)) { ruled = true; closed = true; rules++; lines += pieces.filter(isRule).length; if (count && head < 0) head = count; }
      if (pieces.some(isText)) out.push({ parts: [leaf(pieces.filter(isText))], loose: true });
    } else if (x.kind !== 'R') {
      if ('PVMY'.includes(x.kind)) for (const part of builder.parts({ seq: [x] })) if (!part.item) out.push({ parts: [part] });
    } else {
      if (x.seq.some((y) => typeof y === 'number' && builder.made(y).some(isRule)) && !builder.under(x).some(isText)) { ruled = true; rules++; continue; }
      const cells = [];
      let column = 0;
      for (const y of x.seq) {
        if (y.kind !== 'C') continue;
        if (isNice) fillCutCell(builder, node, y);
        const columns = y.columns || 1;
        cells.push({ node: y, column, columns, rows: rowsSpanned(builder, y), pieces: inPageOrder(withoutNotes(builder, y)) });
        column += columns;
      }
      if (isNice) joinBlocks(builder, cells);
      const filled = cells.filter((c) => c.pieces.some(shows));
      if (!filled.length) {
        if (isBelowAll(cells, out[out.length - 1])) { ruled = true; rules++; if (count && head < 0) head = count; }
        under = columnsRuled(cells);
        if (under.split(' ').length >= column) under = null;
        continue;
      }
      const alone = filled.length === 1 ? contents(builder, filled[0]) : [];
      if (alone.length === 1 && alone[0].role === 'P' && builder.isCaptionOf(node, alone[0])) Object.assign(alone[0], { role: 'Caption', caption: x.from });
      // \caption is a row of a longtable
      if (alone.length === 1 && isCaptionRow(builder, alone[0], filled[0], column)) { out.push({ parts: alone }); continue; }
      if (alone.length === 1 && !count && isTypedCaptionRow(builder, alone[0], filled[0], column)) { out.push({ parts: alone }); ruled = closed = false; under = null; continue; }
      out.push({ cells, ruled, closed, under, lines });
      under = null;
      lines = 0;
      ruled = false;
      closed = false;
      count++;
    }
  }
  const lowest = out.findLastIndex((r) => r.cells);
  const foot = count > 2 ? out[lowest].cells.filter((c) => c.pieces.some(shows)) : [];
  if (foot.length === 1 && TYPED_CAPTION.test(wordsOf(foot[0].pieces)) && !out.slice(0, lowest).some((r) => r.parts?.some((x) => x.role === 'Caption'))) {
    const said = contents(builder, foot[0]);
    if (said.length === 1 && isTypedCaptionRow(builder, said[0], foot[0], out[lowest].cells.reduce((n, c) => Math.max(n, c.column + c.columns), 0))) { out[lowest] = { parts: said }; count--; }
  }
  if (isNice && !rules) rules = linesAcross(builder, node);
  const guessed = head < 0 || head >= count;
  if (guessed) head = rules && count ? Math.min(1, count - 1) : 0;
  return { rows: out, head: head > MAX_HEAD && !out.filter((r) => r.cells).slice(0, head).every(isTitle) ? 1 : head, guessed };
}

/**
 * Whether the rows above the first rule are the first of several blocks alike,
 * each a title over the whole width and rows with the same names: then only
 * the title is a head, for its rows name nothing in the blocks below.
 */
function isFirstOfBlocks(grid, head, columns) {
  const isTitle = (r) => r.cells[0]?.columns >= columns && r.cells[0].pieces.some(shows);
  const starts = grid.flatMap((r, i) => (isTitle(r) ? [i] : []));
  if (columns < 2 || starts[0] !== 0 || starts[1] !== head) return false;
  const blocks = starts.map((from, k) => grid.slice(from + 1, starts[k + 1]).map((r) => wordsOf(r.cells[0]?.pieces || []).trim()));
  return blocks[0].every(Boolean) && blocks.every((names) => names.length === blocks[0].length && names.every((name, i) => name === blocks[0][i]));
}

/**
 * Whether a table is narrow rows of names, each with its values below it and a
 * line before the next ones: BCC | DMP over 4/4 | 34/72, then OBF | HCC. The
 * values above the first line are no names for what stands below it.
 */
function isNamesOverValues(grid, head) {
  const isAll = (r, test) => r.cells.length > 1 && r.cells.every((c) => c.columns === 1 && c.rows === 1 && test(wordsOf(c.pieces).trim()));
  const isName = (w) => /\p{L}/u.test(w) && !/^\d/.test(w);
  const isValue = (w) => /^[\u2212+-]?\d[\d.,/%()±\s]*$/.test(w);
  return head === 2 && grid.length > 3 && grid.length % 2 === 0 && grid.every((r, i) => isAll(r, i % 2 ? isValue : isName) && (i === 0 || !!r.ruled === !(i % 2)));
}

/**
 * Whether a table is three or more blocks alike between lines, and nothing
 * above them: Maxwell over 1873, then Hertz over 1880. What the first block
 * has where all others have a name and a number is no head of theirs.
 */
function areBlocksAlike(grid, head) {
  if (head < 2 || grid.length < 3 * head || grid.length % head || !grid.every((r, i) => !i || !!r.ruled === !(i % head))) return false;
  const at = (i, column) => wordsOf(grid[i].cells.find((c) => c.column === column && c.columns === 1)?.pieces || []).trim();
  const starts = grid.flatMap((_, i) => (i % head ? [] : [i]));
  return grid[0].cells.some(({ column }) => starts.every((i) => /^\p{L}/u.test(at(i, column)) && /^\d[\d.,%]*$/.test(at(i + head - 1, column))));
}

/**
 * Whether a table has groups between lines and no head: the name of each beside
 * its first row, or broken over two, and a number at the end of every row, also
 * of those above the first line.
 */
function areGroupsOfValues(grid, head) {
  if (head < 2 || !grid[head]?.ruled) return false;
  const nameOf = (r) => { const [c] = r.cells; return c?.column === 0 && c.columns === 1 && c.rows === 1 ? wordsOf(c.pieces).trim() : null; };
  const numberOf = (r) => { const c = r.cells.at(-1); return c.column && c.columns === 1 && /^\d[\d.,]*%?$/.test(wordsOf(c.pieces).trim()) ? wordsOf(c.pieces).trim() : ''; };
  // 2019 over 2020 may name columns
  const begins = (i) => !i || !!grid[i].ruled;
  const isNamed = (r, i) => { const name = nameOf(r); return begins(i) ? /^\p{L}{2}/u.test(name || '') : name === '' || (begins(i - 1) && /^\p{Ll}/u.test(name || '')); };
  // or in the middle of its rows: blank | Miller | 53 over NORTH | Baker | 30
  const groups = grid.reduce((out, r, i) => { if (begins(i)) out.push([]); out.at(-1).push(nameOf(r)); return out; }, []);
  const isOne = (g) => g.every((name) => name !== null) && g.filter(Boolean).length === 1 && /^\p{L}{2}/u.test(g.find(Boolean));
  const areNamed = groups.length > 2 && !groups[0][0] && groups.every((g, i) => isOne(g) || (i === groups.length - 1 && g.every((name) => name === '')));
  return grid.every((r, i) => !!numberOf(r) && (areNamed || isNamed(r, i)))
    && !grid.slice(0, head).every((r) => /^(?:19|20)\d\d$/.test(numberOf(r)));
}

/**
 * Whether the first line of a table only parts its rows and ends no head: two or
 * more rows stand above it, and each of them is of the same kind as those below,
 * numbers over numbers and names over names. A head differs from what it names:
 * it is bold, or has words over numbers, or counts on, 10 | 20 | 50, or in years.
 */
function areRowsParted(grid, fonts) {
  const first = grid.findIndex((r, i) => i && r.ruled);
  if (first < 2) return false;
  const kind = (c) => { const w = wordsOf(c.pieces).trim(); return !w ? '' : /^[\u2212+≈~<>±-]?\s*[.\d]/.test(w) ? '1' : /\p{L}/u.test(w) ? 'a' : w; };
  const below = new Map();
  for (const r of grid.slice(first)) for (const c of r.cells) { if (c.columns > 1 || c.rows > 1) return false; if (!below.has(c.column)) below.set(c.column, []); if (kind(c)) below.get(c.column).push(kind(c)); }
  const isOfNumbers = (c) => { const kinds = below.get(c.column) || []; return kinds.length > 1 && kinds.every((k) => k === '1'); };
  const isBold = (r) => { const pieces = r.cells.filter(kind).flatMap((c) => c.pieces).filter((p) => isText(p) && /[\p{L}\d]/u.test(p.text || '')); return pieces.length > 0 && pieces.every((p) => isBoldPiece(p, fonts)); };
  const above = grid.slice(0, first);
  const numbersOf = (r) => r.cells.filter((c) => kind(c) === '1').map((c) => wordsOf(c.pieces).trim());
  const countsOn = (r) => { const n = numbersOf(r); return n.length > 1 && n.every((w, i) => /^\d[\d,]*$/.test(w) && (!i || parseFloat(w.replace(/,/g, '')) > parseFloat(n[i - 1].replace(/,/g, '')))); };
  if (above.every(countsOn) || (above.every(isBold) && !grid.slice(first).every(isBold))) return false;
  return above.every((r) => {
    const own = r.cells.filter(kind);
    return own.every((c) => c.columns === 1 && c.rows === 1 && below.get(c.column)?.includes(kind(c))) && own.some((c) => kind(c) === '1' && isOfNumbers(c)) && !numbersOf(r).every((w) => /^(?:19|20)\d\d$/.test(w));
  });
}

/** How many columns a table has that is cut in halves set beside each other, Boat | Speed || Boat | Speed, or 0: each half has names of its own. */
function partsBeside(heads, columns) {
  const width = (list) => list.reduce((n, c) => n + c.columns, 0);
  if (width(heads) !== columns || heads[0].columns !== 1) return 0;
  // Word | BERT over four columns, and the same again
  const texts = heads.map((c) => `${wordsOf(c.pieces).trim()} ${c.columns}`);
  const isNamed = heads[0].pieces.some(shows);
  for (let n = 2; n <= heads.length / 2; n++) if (heads.length % n === 0 && isNamed && new Set(texts.slice(0, n)).size === n && texts.every((t, i) => t === texts[i % n])) return width(heads.slice(0, n));
  return 0;
}

/** Whether the first two columns are of one kind, as School A | School B, s₁ | s₂ and L1: Seeing | L2: Knowing tell: then the first holds what the others hold, and no names of the rows. */
function areOfAKind(heads) {
  const [one, other] = [0, 1].map((n) => /^(\p{L}.*?)\s?(\d+|(?<=[\s\d])\p{Lu})(?:\.|:\s.*)?$/u.exec(wordsOf(heads.find((c) => c.column === n && c.columns === 1)?.pieces || []).trim()) || []);
  return !!one[1] && one[1] === other[1] && one[2] !== other[2];
}

const OPPOSITES = [/^(advantages|benefits|strengths|pros|opportunities)$/i, /^(disadvantages|drawbacks|limitations|weaknesses|cons|risks|challenges|threats)$/i];
/** Whether two columns are lists beside each other: Inclusion criteria | Exclusion criteria, Pros | Cons. */
function areListsOfTwo(heads) {
  const [one, other] = heads.filter((c) => c.columns === 1).map((c) => wordsOf(c.pieces).trim());
  if (heads.length !== 2 || !one || !other) return false;
  const [first, second] = [one, other].map((w) => /^(\p{L}+)\s(\p{L}{4,})$/u.exec(w) || []);
  return (!!first[2] && first[2].toLowerCase() === second[2]?.toLowerCase() && first[1] !== second[1]) || OPPOSITES.some((is, i) => is.test(one) && OPPOSITES[1 - i].test(other));
}

/** Whether the columns are lists of unequal length, each entry between lines: the last row leaves the first column and another one blank, and nothing is counted. */
function areListsApart(grid, head) {
  const body = grid.slice(head);
  const last = body.at(-1);
  const isBlank = (c) => !c.pieces.some(shows);
  return head === 1 && body.length > 1 && grid[0].cells.length > 1 && !grid[0].cells.some(isBlank) && body.every((r) => r.closed && r.cells.every((c) => c.rows === 1 && !/\d/.test(wordsOf(c.pieces))))
    && body.slice(0, -1).every((r) => !r.cells.some(isBlank)) && isBlank(last.cells[0]) && last.cells.slice(1).some(isBlank) && !last.cells.every(isBlank);
}

/** The cells of a table of one row and nothing else in a cell, \\begin{tabular}{c|c} EM & Acc \\end{tabular}, or null. */
function pairIn(builder, cell) {
  const own = cell.pieces.filter(shows);
  if (cell.columns > 1 || cell.rows > 1 || own.length < 2 || !own.every(isText)) return null;
  const find = (node) => { for (const x of node.seq) if (typeof x === 'object' && x.kind !== 'X') { const found = x.kind === 'A' ? x : find(x); if (found) return found; } return null; };
  const inner = find(cell.node);
  if (!inner || builder.under(inner).filter(shows).length !== own.length) return null;
  const rows = inner.seq.filter((r) => r.kind === 'R' && builder.under(r).some(shows));
  const cells = rows.length === 1 ? rows[0].seq.filter((c) => c.kind === 'C') : [];
  const isShort = (pieces) => pieces.some(shows) && wordsOf(pieces).length < SENTENCE;
  return cells.length > 1 && cells.every((c) => !(c.columns > 1) && isShort(builder.under(c))) ? cells : null;
}

/** Makes columns of the pairs that stand in the cells of one, each in a table of its own: BS | FT below 17M, and 58.9 | 76.3 below that. */
function splitPairs(builder, grid) {
  const columns = maxOf(grid.map((r) => r.cells.reduce((n, c) => n + c.columns, 0)));
  for (let column = columns - 1; column >= 0; column--) {
    const cells = grid.map((r) => r.cells.find((c) => c.column === column)).filter((c) => c?.pieces.some(shows));
    const pairs = new Map(cells.map((c) => [c, pairIn(builder, c)]).filter(([, pair]) => pair));
    const sizes = new Set([...pairs.values()].map((pair) => pair.length));
    if (pairs.size < 2 || sizes.size > 1 || 2 * pairs.size < cells.length) continue;
    const more = [...sizes][0] - 1;
    for (const r of grid) {
      const at = r.cells.findIndex((c) => c.column <= column && c.column + c.columns > column);
      if (at < 0) continue;
      const pair = pairs.get(r.cells[at]);
      for (const c of r.cells.slice(at + 1)) c.column += more;
      if (pair) r.cells.splice(at, 1, ...pair.map((node, i) => ({ node, column: column + i, columns: 1, rows: 1, pieces: builder.under(node) })));
      else r.cells[at].columns += more;
    }
  }
}

/** Puts a cell that reaches up (a \multirow of a negative number, for coloured rows) into the row where it begins. */
function raiseCells(grid) {
  grid.forEach((r, i) => {
    for (const c of r.cells.filter((x) => x.rows < 0)) {
      const blankAt = (r) => { const y = r?.cells.find((z) => z.column === c.column); return !!y && y.columns === c.columns && !y.isRaised && !y.pieces.some(shows); };
      let from = Math.max(0, i + c.rows + 1);
      // counted too short by the author: free rows above it up to a line are its own
      let line = from;
      while (line > 0 && !grid[line].ruled && blankAt(grid[line - 1])) line--;
      if (grid[line].ruled) from = line;
      // or too long: it ends below a line over all columns, and below a cell that has words or had the name of the group above
      const isTaken = (r) => { const y = r.cells.find((z) => z.column === c.column); return !!y && (y.isRaised || y.pieces.some(shows)); };
      for (let k = i; k > from; k--) if (grid[k].closed || isTaken(grid[k - 1])) { from = k; break; }
      const above = grid.slice(from, i).map((x) => x.cells.find((y) => y.column === c.column));
      const rows = above.length + 1;
      c.rows = 1;
      if (rows < 2 || !above.every((x) => x && x.columns === c.columns && !x.pieces.some(shows))) continue;
      const [first] = above;
      [first.node, first.pieces, first.kids, c.node, c.pieces, c.kids] = [c.node, c.pieces, c.kids, first.node, first.pieces, first.kids];
      first.rows = rows;
      c.isRaised = true;
    }
  });
}

/**
 * Puts the name of a block of rows that stands beside its middle, turned or
 * not, into the row where the block begins: told in its own row, it leaves the
 * rows above it to the block before. Only where a line parts the blocks and
 * each has one name, none of them in a first row but one that spans its block.
 */
function raiseNames(grid, head, builder) {
  // blank | Ash beside the middle of a1, a2 and a3, with nothing at all in the first column
  const isEmpty = grid.length > head + 2 && grid.every((r) => r.cells[0]?.column === 0 && r.cells[0].columns === 1 && !r.cells[0].pieces.some(shows));
  const at0 = isEmpty ? 1 : 0;
  const starts = grid.flatMap((r, i) => (i === head || (i > head && r.ruled) ? [i] : []));
  const blocks = starts.map((from, k) => grid.slice(from, starts[k + 1]));
  const nameOf = (r) => r.cells.find((c) => c.column === at0 && c.columns === 1 && c.rows === 1);
  const isNamed = (block) => {
    const at = block.flatMap((r, i) => (nameOf(r)?.pieces.some(shows) ? [i] : []));
    // Blur filter and below it Size = 3: a name on two lines
    return at.length > 0 && at.length < 4 && at.at(-1) - at[0] === at.length - 1 && at.length < block.length - 1 && at[0] > 0 && /\p{L}/u.test(wordsOf(nameOf(block[at[0]]).pieces)) && block.every((r) => nameOf(r) && r.cells.find((c) => c.column === at0 + 1)?.pieces.some(shows));
  };
  const isWhole = (block) => { const name = block[0].cells.find((c) => c.column === at0); return !!name && name.columns === 1 && name.rows > 1 && name.rows >= block.length && name.pieces.some(shows) && !block.slice(1).some((r) => r.cells.some((c) => c.column === at0 && c.pieces.some(shows))); };
  const typed = blocks.filter((block) => !isWhole(block));
  if (blocks.length < 2 || !typed.length || !typed.every(isNamed)) return;
  for (const block of typed) {
    const lines = block.map(nameOf).filter((c) => c.pieces.some(shows));
    if (lines.length > 1) {
      const [top, ...others] = lines;
      const kids = lines.map((c) => contents(builder, c));
      if (!kids.every((own) => own.length === 1 && own[0].role === 'P')) return;
      for (const [own] of kids.slice(1)) { const start = firstText(own); if (start) start.space = true; }
      top.kids = [{ ...kids[0][0], kids: kids.flatMap(([own]) => own.kids) }];
      top.pieces = lines.flatMap((c) => c.pieces);
      for (const c of others) { c.pieces = []; c.kids = []; }
    }
    const [first, name] = [nameOf(block[0]), block.map(nameOf).find((c) => c.pieces.some(shows))];
    [first.node, first.pieces, first.kids, name.node, name.pieces, name.kids] = [name.node, name.pieces, name.kids, first.node, first.pieces, first.kids];
    first.rows = block.length;
    first.namesBlock = at0 > 0;
  }
}

/** What an author calls a sign drawn by a macro of the document: \YesMark is "yes". */
const SIGNS = { c: 'check mark', check: 'check mark', tick: 'check mark', x: 'cross', cross: 'cross' };
function nameOfSign(source) {
  const macro = /^\s*(?:&\s*)?\\([A-Za-z]{2,})\s*(?:(?:\{\})\s*)?(?:(?:&|\\\\|\\(?:bottomrule|hline)\b)[^]*)?$/.exec(source)?.[1];
  const name = macro?.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/ ?(mark|sign|symbol|icon)$/, '');
  return SIGNS[name] || (name?.length > 1 ? name : null);
}

/** A cell with nothing but a drawing: the drawing says something. */
function drawnCell(builder, cell) {
  const drawing = cell.pieces.filter((p) => p.kind === 'W' && p.box && p.stream?.page);
  if (!drawing.length || cell.pieces.some(shows) || drawing.every((p) => p.running)) return [];
  return builder.picture(drawing, null, 'drawing', cell.node.event);
}

/** Whether a row has numbers, but no years, in all cells behind the first: what a table holds, no names of columns. */
function holdsNumbers(row) {
  const words = row.cells.filter((c) => c.column && c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim());
  return words.length > 0 && words.every((w) => /^[\u2212+-]?[\d.,\s]*\d%?$/.test(w) && !/^(19|20)\d\d$/.test(w)) && /\p{L}/u.test(wordsOf(row.cells[0].pieces));
}

/** What a cell of values holds: 120, 95 b with the letter of a note, 0.12 (0.03), 3–5, $1,200, 45%, 0.12***. A clock time or (1) may name a column. */
const isValue = (w) => w.length < SENTENCE && (/^\(\d*\.\d+\)$/.test(w) || /^[$€£≈~∼<>≤≥]?\s*[\u2212+-]?\s*\.?\d[\d.,\s%()[\]±×–—\u2212+-]*(?:[eE][\u2212+-]?\d+)?\s*(?:[*∗†‡§]{1,4}|(?<=[\d%)] ?)[a-h](?:,\s?[a-h])*)?$/u.test(w));
/** [0.51, 0.55], from one value to another. */
const isRange = (w) => /^[[(]\s*[\u2212+-]?\d[\d.]*\s*[,;–]\s*[\u2212+-]?\d[\d.]*\s*[\])]$/.test(w);
const isSign = (w) => /^[✓✔✗✘×√•●◦○∘⋆★☆+]+$/.test(w);
const isDash = (w) => /^(?:[\u2212–—-]{1,3}|n\/?a)?$/i.test(w);
/** Whether a named row holds values and the ones below it hold values too: it is one of them and names no column. */
function isRowOfValues([row, ...others]) {
  const wordsAt = (r, column) => wordsOf(r.cells.find((c) => c.column === column)?.pieces || []).trim();
  const own = row.cells.filter((c) => c.column && c.pieces.some(shows)).map((c) => [c.column, wordsOf(c.pieces).trim()]);
  return own.length > 0 && /\p{L}/u.test(wordsOf(row.cells[0].pieces)) && own.every(([, w]) => isValue(w) || isDash(w)) && !own.every(([, w]) => /^(?:19|20)\d\d$/.test(w))
    && own.some(([, w]) => !isDash(w)) && others.some((r) => own.every(([column]) => isValue(wordsAt(r, column)) || isDash(wordsAt(r, column))));
}

/** Whether a row of two cells reads as a phrase: Opened | at five. */
const goesOnInLine = ({ cells }) => { const filled = cells.filter((c) => c.pieces.some(shows)); return filled.length === 2 && /^\p{Ll}+ \S/u.test(wordsOf(filled[1].pieces)); };

/** A value for each name: two columns whose second has a number in all rows, the first one too, so that no row names the columns. */
/** Whether a table says one thing to each name: two columns, without a head there is nothing to ask for. */
const isListOfNames = (grid) => grid.length > 2 && grid.every((r) => r.cells.filter((c) => c.pieces.some(shows)).length === 2);
/**
 * Names in two columns, line by line of one kind, without a line below the first: Anna | Bert,
 * Audrey | Blanche. None of them is over the others. The last line may be short of one,
 * and one in ten may look otherwise; a word and what it means are of two lengths.
 */
function isListOfPeers(grid) {
  const said = grid.map((r) => r.cells.map((c) => wordsOf(c.pieces).trim()).filter(Boolean));
  if (grid.length < 4 || said[0].length !== 2 || said.some((own, i) => own.length !== 2 && !(own.length === 1 && i === said.length - 1))) return false;
  const count = (w) => w.split(/\s+/).length;
  // 4D Tracer and npm are names, 3D, 4 mm and 100ppm are none
  const isName = (w) => (/^\p{Lu}|^\p{Ll}\S+$/u.test(w) || (/^\d+\p{L}/u.test(w) && /\p{L}{3}/u.test(w) && !/^\d+\p{Ll}+$/u.test(w))) && w.length < 40 && count(w) < 5 && !/[.:;!?]$/.test(w);
  const usual = (n) => said.map((own) => own[n]).filter(Boolean).map(count).sort((a, b) => a - b)[said.length >> 1] ?? 1;
  const all = said.flat();
  return said[0].every(isName) && all.filter(isName).length >= 0.9 * all.length && usual(0) === usual(1) && all.filter((w) => count(w) < 3).length > (grid.length < 8 ? all.length - 1 : 0.6 * all.length);
}
/** Whether no other row has letters of the fonts of the first: bold, italic or small capitals. */
function isSetApart([first, ...rows]) {
  const fontsOf = (r) => new Set(r.cells.flatMap((c) => c.pieces).filter((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text || '')).map((p) => p.font));
  const own = fontsOf(first);
  return own.size > 0 && !rows.some((r) => [...fontsOf(r)].some((font) => own.has(font)));
}

/** Whether every row is a name and its share: Rye | 60 %. */
function areShares(grid) {
  const rows = grid.map((r) => r.cells.filter((c) => c.pieces.some(shows)));
  return rows.length > 2 && rows.every((r) => r.length === 2 && r[1].column === 1 && /\p{L}{2}/u.test(wordsOf(r[0].pieces)) && /^\d+(?:[.,]\d+)?\s*%$/.test(wordsOf(r[1].pieces).trim()));
}

function isListOfValues(grid) {
  const rows = grid.map((r) => r.cells.filter((c) => c.pieces.some(shows)));
  // 60 % is a share and no name, where every other row has one too and no line of its own parts the first from them
  if (areShares(grid) && new Set(grid.slice(1).map((r) => !!r.ruled)).size === 1) return true;
  return rows.length > 2 && rows.every((r) => r.length === 2 && r[1].column === 1) && rows.filter(([, c]) => /^[\[(]?[\u2212+-]?\d/.test(wordsOf(c.pieces).trim())).length > 0.8 * rows.length
    && /^[\u2212+-]?(?!(19|20)\d\d\b)\d+(\.\d+)?\s*\S*[^\W\d_]/u.test(wordsOf(rows[0][1].pieces).trim());
}

/** Words that name a column beside another one: Parameter | Value. */
const NAMES_A_COLUMN = /^(?:(?:hyper)?parameters?|settings?|options?|names?|items?|keys?|values?|symbols?|notation|meanings?|descriptions?|definitions?|propert(?:y|ies)|types?|units?|metrics?|scores?|results?|variables?|attributes?|fields?|features?|terms?|categor(?:y|ies)|class(?:es)?|numbers?|counts?|totals?|examples?|details|default|quantit(?:y|ies)|components?|modules?|models?|methods?|datasets?|statistics?)$/i;
/** Whether each of two columns' rows explains a sign or an abbreviation, the first like all others: X_t | the wind at noon, or OMD | Old mill of Dunham. Sign | Meaning above them is a head. */
function isListOfSigns(grid) {
  if (grid.length < 4 || !grid.every((r) => r.cells.length === 2 && r.cells.every((c) => c.columns === 1 && c.rows === 1 && c.pieces.some(shows)))) return false;
  const [firsts, seconds] = [0, 1].map((k) => grid.map((r) => wordsOf(r.cells[k].pieces).trim()));
  const kinds = firsts.map((w, i) => (w.length < 9 && !/\s/.test(w) ? (hasFormula(grid[i].cells[0].node) ? 'sign' : /^\p{Lu}[\p{Lu}\p{N}-]+$/u.test(w) ? 'short' : '') : ''));
  const isLikeAll = !!kinds[0] && kinds.filter((kind) => kind === kinds[0]).length > 0.7 * kinds.length;
  // Wind field | NORTH99-OLD: a code is what one thing is set to
  return isLikeAll || /^(?=\S*\p{L}{2})(?=\S*\d\d)\S+$/u.test(seconds[0]);
}

/** Whether a table without a line below its first row says one thing of each name, Owner | Ann Oar and Sacks in May | 41: numbers and words in turn, so that no column has a name. */
function isListOfFacts(grid) {
  const rows = grid.map((r) => r.cells.filter((c) => c.pieces.some(shows)));
  if (rows.length < 3 || !rows.every((r) => r.length === 2 && r.every((c) => c.columns === 1))) return false;
  const [names, facts] = [0, 1].map((n) => rows.map((r) => wordsOf(r[n].pieces).trim()));
  const isNumber = (w) => /^[^\p{L}]*\d/u.test(w);
  if ([names[0], facts[0]].some((w) => NAMES_A_COLUMN.test(w)) || !names.every((w) => /^\p{L}{2}/u.test(w)) || new Set(names).size < names.length) return false;
  return facts.slice(1).some(isNumber) && facts.slice(1).some((w) => !isNumber(w) && /\p{L}/u.test(w));
}
/** The same where a sign and its meaning stand before the value, N | Number of steps | 20, in all rows alike. */
function isListOfSettings(grid) {
  const rows = grid.map((r) => r.cells.filter((c) => c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim()));
  return rows.length > 3 && rows[0].length > 2 && !/^(19|20)\d\d$/.test(rows[0].at(-1))
    && rows.every((r) => r.length === rows[0].length && /^[\u2212+-]?\d[\d.,]*%?$/.test(r.at(-1)) && r.slice(0, -1).every((w) => /^\p{L}/u.test(w)));
}

/** Whether the second row names columns under a first one of nothing but spans, with no line across below either: Old press | New press over Step | Hours | Step | Hours, and values below these. */
function hasNamesUnderSpans(grid) {
  if (grid.length < 4) return false;
  const filled = (r) => r.cells.filter((c) => c.pieces.some(shows));
  const wordsAt = (r, column) => wordsOf(r.cells.find((c) => c.column === column)?.pieces || []).trim();
  const [top, own] = grid.map(filled);
  // Mill may stand in both rows
  const over = top[0]?.column === 0 && top[0].columns === 1 && !isValue(wordsOf(top[0].pieces).trim()) ? top.slice(1) : top;
  // Mill | Spring | Autumn over North | open | closed | open | closed: a mill, and no second name for them
  if (over !== top && own[0]?.column === 0 && wordsOf(own[0].pieces).trim() !== wordsOf(top[0].pieces).trim()) return false;
  // Spring | Autumn | Mean: the last of them may stand over one column
  const isWord = (c) => { const w = wordsOf(c.pieces).trim(); return /\p{L}/u.test(w) && w.length <= SENTENCE && !isValue(w); };
  if (!over.some((c) => c.columns > 1) || !over.every((c) => c.rows === 1 && (c.columns > 1 || isWord(c)))) return false;
  const under = own.filter((c) => over.some((o) => c.column >= o.column && c.column < o.column + o.columns));
  if (!own.every((c) => c.columns === 1 && c.rows === 1) || under.length < over.reduce((n, o) => n + (o.columns > 1 ? o.columns : 0), 0)) return false;
  if (!own.every((c) => { const w = wordsOf(c.pieces).trim(); return /\p{L}/u.test(w) && w.length <= SENTENCE && !isValue(w) && !/^[\u2212+-]?\d/.test(w); })) return false;
  // closed | closed | 4 | 5 is a row of data: two columns below one title have two names
  const namesOf = (o) => under.filter((c) => c.column >= o.column && c.column < o.column + o.columns).map((c) => wordsOf(c.pieces).trim());
  if (!over.every((o) => (o.columns < 2 ? namesOf(o).length < 2 : new Set(namesOf(o)).size === o.columns))) return false;
  // nor do they change places: open | closed | closed | open
  const [first, ...others] = over.filter((o) => o.columns > 1).map(namesOf);
  if (others.some((names) => names.join('\n') !== first.join('\n') && [...names].sort().join('\n') === [...first].sort().join('\n'))) return false;
  const holdsValues = ({ column }) => { const below = grid.slice(2).map((r) => wordsAt(r, column)).filter(Boolean); return below.length > 1 && below.every((w) => isValue(w) || isDash(w)); };
  return under.filter(holdsValues).length >= (over.length > 1 ? under.length / 2 : under.length);
}

/** Whether the second row counts under each span of the first one, with no line across below either: North | South over 0 | 1 | 3 | 0 | 1 | 3, and values of another kind below these. */
function countsUnderSpans(grid) {
  if (grid.length < 4) return false;
  const filled = (r) => r.cells.filter((c) => c.pieces.some(shows));
  const wordsAt = (r, column) => wordsOf(r.cells.find((c) => c.column === column)?.pieces || []).trim();
  const [top, own] = grid.map(filled);
  const spans = top.filter((c) => c.column);
  const numbers = own.filter((c) => c.column);
  if (spans.length < 2 || !spans.every((c) => c.columns > 1 && c.rows === 1 && !isValue(wordsOf(c.pieces).trim())) || numbers.some((c) => c.columns > 1 || c.rows > 1)) return false;
  // a name in the corner of both would make the second row one of the rows
  if (top.length > spans.length && own.length > numbers.length) return false;
  const counts = spans.map((o) => Array.from({ length: o.columns }, (_, k) => wordsAt(grid[1], o.column + k)));
  const [first] = counts;
  if (numbers.length !== counts.flat().length || !first.every((w, k) => /^\d{1,5}$/.test(w) && (!k || Number(w) > Number(first[k - 1]))) || !counts.every((c) => String(c) === String(first))) return false;
  const below = grid.slice(2).flatMap((r) => numbers.map((c) => wordsAt(r, c.column))).filter((w) => w && !isDash(w));
  return below.length > numbers.length && below.every(isValue) && below.filter((w) => /^\d{1,5}$/.test(w)).length < 0.2 * below.length;
}

/** Where a head that no rule ends goes to: over the rows a cell of the first one spans; a name beside a group of rows makes the first row no head. */
function spannedHead(grid, head) {
  const reach = head ? maxOf(grid[0].cells.map((c) => c.rows)) : 1;
  if (reach < 2 && head === 1 && (hasNamesUnderSpans(grid) || countsUnderSpans(grid))) return 2;
  if (reach < 2) return head && (holdsNumbers(grid[0]) || isRowOfValues(grid) || goesOnInLine(grid[0])) ? 0 : head;
  const hasWords = (c) => /\p{L}/u.test(wordsOf(c.pieces));
  return reach < grid.length && reach <= MAX_HEAD && (reach === 2 || grid[0].cells.every(hasWords)) ? reach : 0;
}

/** Where the head of a table without any line ends: rows of titles over several columns, then a name for each column, then numbers below those titles in every row. */
function headUnderTitles(grid) {
  if (grid.some((r, i) => i && r.ruled)) return 0;
  const filled = (r) => r.cells.filter((c) => c.pieces.some(shows));
  // Corn may reach down beside Hill | Vale to Mass | Price
  const isTitles = (r) => { const own = filled(r).filter((c) => c.column || c.rows < 2); return own.length > 0 && own.every((c) => c.columns > 1 && c.column); };
  const at = grid.findIndex((r) => !isTitles(r));
  if (at < 1 || at >= MAX_HEAD || grid.length < at + 3) return 0;
  const [names, titles] = [filled(grid[at]), filled(grid[0]).filter((c) => c.column)];
  const isBelow = (c) => titles.some((t) => c.column >= t.column && c.column < t.column + t.columns);
  const isName = (c) => c.columns === 1 && /\p{L}/u.test(wordsOf(c.pieces)) && !/^\W*\d/.test(wordsOf(c.pieces).trim()) && wordsOf(c.pieces).length <= SENTENCE;
  const isNumber = (c) => /^[\u2212+-]?\d[\d.,]*%?$/.test(wordsOf(c.pieces).trim());
  return names.filter(isBelow).length > 1 && names.every(isName) && grid.slice(at + 1).every((r) => { const own = filled(r).filter(isBelow); return own.length > 1 && own.every(isNumber); }) ? at + 1 : 0;
}

const hasFormula = (node) => node.seq.some((x) => typeof x === 'object' && x.kind !== 'X' && ((x.kind === 'M' && !!x.list?.length) || hasFormula(x)));

/** Characters: longer than a name of a column. */
const SENTENCE = 60;

/** How many of a row's cells behind the first are words, 0 to 1; -1 when there are too few to tell. "127 sacks each" is a value. */
const isWord = (c) => /\p{L}{4}/u.test(wordsOf(c.pieces)) && !/^\W*\d/.test(wordsOf(c.pieces));
const wordShare = (cells) => (cells.length > 1 ? cells.filter(isWord).length / cells.length : -1);
const behindFirst = (row) => row.cells.filter((c) => c.column && c.pieces.some(shows));
const isDecimal = (c) => !!c && /^[\u2212+-]?\d+[.,]\d+$/.test(wordsOf(c.pieces).trim());
/** Whether a cell is a whole sentence, "This mill has 4 sails.": it says something of its column and does not name it. */
const isSentence = (c) => { const w = wordsOf(c.pieces).trim(); return /[\p{L}\p{N}][.!?]$/u.test(w) && w.split(/\s+/).length > 3; };
/** Whether row `i` has words and the one below it none, as the names of columns over numbers. */
function namesColumns(grid, i, least = 0.5) {
  if (behindFirst(grid[i]).every(isSentence)) return false;
  // a value above a value is none: | in a row | 0.16 | over | Ref. [2] | 1.00 |
  if (grid[i].cells.some((c) => isDecimal(c) && isDecimal(grid[i + 1]?.cells.find((d) => d.column === c.column)))) return false;
  const below = i + 1 < grid.length ? wordShare(behindFirst(grid[i + 1])) : -1;
  return wordShare(behindFirst(grid[i])) >= least && below >= 0 && below <= 0.3;
}

/** Titles over the halves of a table, typed as Spring & & Autumn & \\\\, above a row of names for all columns: each title reaches over the empty cells behind it. */
function spreadTitles(grid, head) {
  if (head !== 1 || grid.length < 4 || !grid[2].ruled || grid.slice(3).every((r) => r.ruled)) return;
  const [titles, names] = grid;
  const cells = titles.cells.filter((c) => c.pieces.some(shows));
  const columns = maxOf(grid.map((r) => r.cells.reduce((n, c) => n + c.columns, 0)));
  if (cells.length < 2 || cells[0].column !== 0 || titles.cells.some((c) => c.columns > 1 || c.rows > 1)) return;
  const ends = cells.map((c, i) => cells[i + 1]?.column ?? columns);
  if (cells.some((c, i) => ends[i] - c.column < 2) || names.cells.length !== columns || !names.cells.every((c) => c.columns === 1 && /\p{L}/u.test(wordsOf(c.pieces)) && wordsOf(c.pieces).length <= SENTENCE)) return;
  cells.forEach((c, i) => { c.columns = ends[i] - c.column; });
  titles.cells = cells;
}

/**
 * Whether the second row, with a line on both sides, names the parts of the columns that a title above it spans and leaves the others blank: Mill | Corn | SC1 over CPU | GPU.
 * Where the corner is blank it may say what is told: Milk, for blank | Days | Sheep over Milk | blank | North | 2D.
 */
function namesParts([titles, names, below]) {
  if (!names?.ruled || !below?.ruled || !titles.cells.some((c) => c.columns > 1) || names.cells.some((c) => c.columns > 1 || c.rows > 1)) return false;
  const shown = (c) => c.pieces.some(shows);
  const isName = (x) => { const w = wordsOf(x.pieces).trim(); return /\p{L}/u.test(w) && !isValue(w) && w.length <= SENTENCE; };
  const under = titles.cells.filter((c) => c.columns > 1).map((c) => names.cells.filter((x) => x.column >= c.column && x.column < c.column + c.columns).map((x) => wordsOf(x.pieces).trim()).join('\n'));
  const isSame = under.length > 1 && under.every((w) => w === under[0]);
  return titles.cells.every((c) => {
    const parts = names.cells.filter((x) => x.column >= c.column && x.column < c.column + c.columns);
    if (c.columns === 1) return !parts.some(shown) || (c.column === 0 && !shown(c) && parts.every(isName));
    // 1 day | 7 days under each of several spans
    return parts.length === c.columns && parts.every(isName) && (isSame || parts.some((x) => /^\p{L}/u.test(wordsOf(x.pieces).trim())));
  });
}

/** Whether a row counts the columns behind the first, (1) | (2) | (3). */
const isCountOfColumns = (r) => { const own = r?.cells.filter((c) => c.column && c.pieces.some(shows)) || []; return own.length > 1 && own.every((c, i) => wordsOf(c.pieces).trim() === `(${i + 1})`); };
/** The same as long as the rows found are titles over several columns again: Mills over Hill | Vale over Mass | Price. */
function deepHead(grid, head) {
  for (let from = head; ;) { const to = wholeHead(grid, from); if (to <= from || to > MAX_HEAD || from < 1) return to; from = to; }
}
/** Where the head ends when the rows above the first rule hold only titles over several columns: behind the names of the columns, at the next rule or where the numbers begin. */
function wholeHead(grid, head) {
  const filled = (r) => r.cells.filter((c) => c.pieces.some(shows));
  // the rule below the first row is only that of its groups: a name beside them reaches on below it
  const below = maxOf(grid[0].cells.map((c) => c.rows));
  if (head === 1 && below > 1 && below <= MAX_HEAD && grid[below]?.ruled && !holdsNumbers(grid[0]) && grid[0].cells.some((c) => c.columns > 1)) return below;
  const over = head && filled(grid[head - 1]).filter((c) => c.column || c.columns > 1);
  // (1) | (2) | (3) above the names of those columns
  if (head === 1 && isCountOfColumns(grid[0]) && !isCountOfColumns(grid[1]) && namesColumns(grid, 1, 1)) return 2;
  if (!over?.length || !over.every((c) => c.columns > 1)) return head === 1 && namesParts(grid) ? 2 : head;
  const next = grid.findIndex((r, i) => i > head && r.ruled);
  if ((next < 0 || next - head > 2) && namesColumns(grid, head)) return head + 1;
  // Text | Video above sentences and pictures: the first alone names the columns
  if (filled(grid[head]).length > 1 && filled(grid[head]).every((c) => c.columns === 1 && isWord(c) && !isSentence(c)) && grid[head + 1] && grid.slice(head + 1, next < 0 ? undefined : next).every((r) => filled(r).every((c) => isSentence(c) || c.pieces.some(isImage)))) return head + 1;
  if (next < 0 || next - head > 2 || (next > MAX_HEAD && !grid.slice(0, head).every(isTitle))) return head;
  const names = grid.slice(head, next).flatMap(filled);
  // the values of what the first cell names, one for each column: Width | 4 | 8 | 16
  const [first, ...values] = filled(grid[head]).map((c) => wordsOf(c.pieces).trim());
  const isSeries = next === head + 1 && values.length > 1 && /\p{L}/u.test(first) && values.every((w, i) => /^\d[\d.,]*$/.test(w) && (!i || parseFloat(w) > parseFloat(values[i - 1])));
  // and the same below each title: Days | 0 | 4 | 0 | 4 under blank | Pears | Plums
  const isNumber = (w) => /^\d[\d.,]*$/.test(w);
  const isSeriesBelow = (t) => { const own = filled(grid[head]).filter((c) => c.column >= t.column && c.column < t.column + t.columns).map((c) => wordsOf(c.pieces).trim()); return own.length === t.columns && own.every((w, i) => isNumber(w) && (!i || parseFloat(w) > parseFloat(own[i - 1]))); };
  const areSeries = next === head + 1 && /\p{L}/u.test(first) && !filled(grid[head - 1]).some((c) => c.column === 0) && over.length > 1 && over.every(isSeriesBelow) && new Set(over.map((t) => filled(grid[head]).filter((c) => c.column >= t.column && c.column < t.column + t.columns).map((c) => wordsOf(c.pieces).trim()).join('\n'))).size === 1;
  if (isSeries || areSeries) return next;
  // sentences are no names of columns; one below the names, over several of them, says what those hold
  const isNamed = filled(grid[head]).length > 2;
  if (names.some((c) => !(isNamed && c.columns > 1) && wordsOf(c.pieces).length > SENTENCE)) return head;
  // ∆ = 2, whose ∆ is no letter, names a column too
  // and so does a % beside kg
  return names.filter((c) => /\p{L}|\S\s*=\s*\S|^[%‰#€$£°]$/u.test(wordsOf(c.pieces).trim())).length > 0.7 * names.length ? next : head;
}

const BOLD_FONT = /b[xh]\d|bold|-bd|dem[iy]|b\d[a-z]$|bxti|^ecbi|^t1xb|(^|-)q(tm|pl|hv|cr|bk|cs)b|^Lin(?:Libertine|Biolinum)(?:M?T|O)[BZ]/i;
/** What `test` says of a name: a document has few fonts, and each of its characters asks. */
function byName(test) {
  const known = new Map();
  return (name) => { let is = known.get(name); if (is === undefined) { if (known.size > 5000) known.clear(); known.set(name, is = test(name)); } return is; };
}
/** microtype stretches each line's font by itself: ptmb8t+20. */
const isBoldFont = byName((name) => BOLD_FONT.test((name || '').replace(/[+-]\d+$/, '')));
const isBoldName = byName((name) => /bold|[-_](?:bd|heavy|black)(?![a-z])/i.test(name));
/** TeX may have one name for all weights of a font of the author's own: the PDF tells them apart. */
const isBoldPiece = (p, fonts) => isBoldFont(fonts[p.font]) || (!!p.pdfFont?.dict && isBoldName(baseName(p.pdfFont.dict)));

/** Whether all letters of a cell are bold. */
const isBoldCell = (c, fonts) => { const own = c.pieces.filter((p) => isText(p) && p.text.trim()); return own.length > 0 && own.every((p) => isBoldPiece(p, fonts)); };
/** Whether each row below the head begins in bold letters and no other cell has them: 96 | 0.63 | 0.64 is named so, also where the names are numbers. */
function hasBoldNames(grid, head, fonts) {
  const isBold = (c) => isBoldCell(c, fonts);
  const rows = grid.slice(head).map((r) => r.cells.filter((c) => c.pieces.some(shows)));
  return head > 0 && rows.length > 2 && rows.every((r) => r.length > 1 && r[0].column === 0 && r[0].columns === 1 && isBold(r[0])) && !rows.some((r) => r.slice(1).some(isBold));
}

/** Fonts for italics and small capitals: cmti10, ecti1000, cmcsc10, eccc1000, ptmri8t, LMRoman10-Italic, LMRomanCaps10. */
const SLANTED_FONT = /^(?:cm|ec|sf|t[1-5])(?:ti|sl|csc|cc|sc)\d|^p[a-z]{2}r(?:i|c|o)[78]|ital|obli|slant|caps/i;
/** Whether the first row alone is in italics or small capitals from end to end; for tables without lines. */
function isSlantedHead(grid, fonts) {
  const lettersOf = (r) => r.cells.filter((c) => c.pieces.some(shows)).map((c) => c.pieces.filter((p) => isText(p) && /\p{L}/u.test(p.text || '')));
  const isSlanted = (p) => SLANTED_FONT.test((fonts[p.font] || '').replace(/[+-]\d+$/, ''));
  if (grid.length < 3) return false;
  const [first, ...others] = grid.map(lettersOf);
  return first.length > 1 && first.every((own) => own.length > 0 && own.every(isSlanted)) && others.flat(2).length > 0 && !others.flat(2).some(isSlanted);
}

/** Whether the first row names the columns in bold letters, which those below do not have; for tables without lines. */
function isBoldHead(grid, fonts) {
  const names = (r) => r.cells.filter((c) => c.column).map((c) => c.pieces.filter((p) => isText(p) && /\p{L}/u.test(p.text || ''))).filter((l) => l.length);
  const isBold = (l) => l.every((p) => isBoldPiece(p, fonts));
  if (grid.length < 3) return false;
  const [first, ...others] = grid.map(names);
  const isFilled = grid.slice(1).some((r) => r.cells.some((c) => c.column && c.pieces.some((p) => isText(p) && /\p{N}/u.test(p.text || ''))));
  return first.length > 1 && first.every(isBold) && (others.flat().length > 0 || isFilled) && !others.flat().some(isBold);
}

/** The rows of names below the head of a table whose lines tell nothing: Corn | Length | Width over values, as Corn | Mass | Price at the top. `rows`: the words of their cells. */
function headsAgain(rows, head) {
  const names = rows[head - 1];
  const areNames = (own) => own.length > 2 && own.length === names.length && own.every((w) => w && w.length <= SENTENCE && /\p{L}{2}/u.test(w) && !/^\W*\d/.test(w)) && new Set(own).size === own.length;
  if (!names || !areNames(names)) return [];
  const areValues = (own) => own?.length === names.length && own.slice(1).every((w) => isValue(w) || isDash(w)) && own.slice(1).some(isValue);
  return [...rows.keys()].filter((i) => i > head && rows[i][0] === names[0] && areNames(rows[i]) && areValues(rows[i - 1]) && areValues(rows[i + 1]));
}

/**
 * Where the head of a table without any line ends, by what it is: words or
 * signs in each cell, and below most of them nothing but values; or, where
 * \\rowcolor sets it apart from all others, words alone. A second row that
 * leaves the first cell blank goes on with it: (kg) | (m).
 */
function headByKind(grid, isSetApart) {
  if (grid.length < 3) return 0;
  // below a title over all columns, or (1) | (2) | (3)
  const [first] = grid[0].cells.filter((c) => c.pieces.some(shows));
  if (grid.length > 3 && ((grid[0].cells.length === 1 && first?.columns > 2 && wordsOf(first.pieces).length <= SENTENCE) || isCountOfColumns(grid[0]))) { const below = headByKind(grid.slice(1), false); return below && below + 1; }
  const said = grid.map((r) => new Map(r.cells.filter((c) => c.pieces.some(shows)).map((c) => [c.column, wordsOf(c.pieces).trim()])));
  const columns = maxOf(grid.map((r) => r.cells.reduce((n, c) => n + c.columns, 0)));
  const areNames = (i) => {
    const own = [...said[i]].filter(([column]) => column);
    return own.length === columns - 1 && grid[i].cells.every((c) => c.columns === 1) && own.every(([, w]) => w.length <= SENTENCE && !isValue(w) && !isDash(w) && !isSign(w) && !/^[\u2212+-]?[\d.]|[.;:!?]$/.test(w) && /[\p{L}%]/u.test(w));
  };
  // 2019 | 2020 | 2021 over what is no year
  const years = [...said[0]].filter(([column]) => column).map(([, w]) => (/^(?:19|20)\d\d$/.test(w) ? Number(w) : NaN));
  const areYears = years.length === columns - 1 && years.every((n, i) => !i || n > years[i - 1]) && !Number.isNaN(years[0]) && !said.slice(1).some((r) => [...r].some(([column, w]) => column && /^(?:19|20)\d\d$/.test(w)));
  if (columns < 3 || !(areYears || (areNames(0) && new Set(said[0].values()).size === said[0].size))) return 0;
  const head = !areYears && grid.length > 3 && !said[1].has(0) && areNames(1) ? 2 : 1;
  const again = headsAgain(grid.map((r) => r.cells.map((c) => wordsOf(c.pieces).trim())), head);
  const isOfValues = ([column]) => { const below = said.filter((r, i) => i >= head && !again.includes(i)).map((r) => r.get(column) || ''); const values = below.filter((w) => isValue(w) || isSign(w)); return values.length > 1 && values.length > 0.5 * below.length && values.length + below.filter(isDash).length > 0.8 * below.length; };
  const found = [...said[0]].filter(([column]) => column).filter(isOfValues).length;
  return isSetApart || (found > 1 && found >= (columns - 1) / 2) ? head : 0;
}

/** Whether the group that a name in the first column stands beside has one row more than the author has counted: no line parts that one from the others, and one stands below it. */
function isShortByOne(grid, i, c) {
  const last = grid[i + c.rows];
  return c.rows > 2 && c.column === 0 && c.pieces.some(shows) && !!last && !last.ruled && last.cells[0]?.column === 0 && last.cells[0].columns === c.columns && !last.cells[0].pieces.some(shows)
    && last.cells.some((x) => x.pieces.some(shows)) && !grid.slice(i + 1, i + c.rows).some((r) => r.ruled) && (!grid[i + c.rows + 1] || grid[i + c.rows + 1].ruled);
}

/** Whether a row is the first of a group, its name before the values of its first line: New | by boat | 0.2 above a row that leaves the first column blank. */
function beginsGroup(grid, i) {
  const [name, below] = [grid[i], grid[i + 1]].map((r) => r?.cells[0]);
  if (!below || grid[i + 1].ruled || name?.columns !== 1 || !name.pieces.some(shows) || below.pieces.some(shows)) return false;
  // Care | Miller | Rye over blank | Stone | ✓: the second column names the lines of the group
  if ([grid[i], grid[i + 1]].every((r) => r.cells[1]?.column === 1 && r.cells[1].columns === 1 && /\p{L}{3}/u.test(wordsOf(r.cells[1].pieces))) && grid[i].cells.length > 2) return true;
  return behindFirst(grid[i]).some((c) => { const w = wordsOf(c.pieces).trim(); return /^[\u2212+-]?\d[\d.,±×()\s\u2212+-]*%?$/.test(w) && !/^(19|20)\d\d$/.test(w); });
}

/** Whether all a row holds are names over several columns each, none of them over all. */
const spansColumns = ({ cells }, corner = '') => { const own = cells.filter((c) => c.pieces.some(shows) && !(c === cells[0] && c.columns === 1 && corner && wordsOf(c.pieces).trim() === corner)); return own.length > 1 && !own.includes(cells[0]) && own.every((c) => c.columns > 1 && /\p{L}/u.test(wordsOf(c.pieces))); };

/** Which rows below the head are heads again: a row of the head repeated word by word; words below a rule and over numbers, in a table of numbers. */
function laterHeads(grid, head, fonts) {
  const found = namesLater(grid, head, fonts);
  if (head && !grid.some((r, i) => i && r.ruled)) for (const i of headsAgain(grid.map((r) => r.cells.map((c) => wordsOf(c.pieces).trim())), head)) found.add(i);
  // blank | (1) | (2) | (3) below the title of a panel: the numbers of the columns, as in the brackets below them stand errors
  grid.forEach((r, i) => {
    const own = r.cells.filter((c) => c.pieces.some(shows)).map((c) => (c.column && c.columns === 1 ? /^\((\d{1,2})\)$/.exec(wordsOf(c.pieces).trim())?.[1] : null));
    if (i >= head && own.length > 1 && own.every((n, k) => Number(n) === k + 1)) found.add(i);
  });
  // Amount [kg] | Hay | Rye below a line, over values as those above it are: the head of a second table with the same columns
  const isAllValues = (r) => { const own = behindFirst(r).map((c) => wordsOf(c.pieces).trim()); return own.length > 1 && own.every((w) => isValue(w) || isDash(w)); };
  grid.forEach((r, i) => {
    if (!head || i < head + 2 || i > grid.length - 3 || !r.ruled || found.has(i) || ![i - 1, i - 2, i + 1, i + 2].every((n) => n < head || isAllValues(grid[n]))) return;
    const own = behindFirst(r).map((c) => wordsOf(c.pieces).trim());
    const first = wordsOf(r.cells[0]?.pieces || []).trim();
    const areNames = own.length > 1 && own.length === behindFirst(grid[i + 1]).length && own.every((w) => /\p{L}{2}/u.test(w) && !isValue(w) && w.length < 30 && !/^(?:yes|no|none|open|closed)$/i.test(w)) && new Set(own).size === own.length;
    if (areNames && first && (grid[i + 1].ruled || /[[(].+[\])]$/.test(first))) found.add(i);
  });
  // blank | p = 10 over all others, and blank | (C1) over two | blank | (C2) over two, above a row with its name and its values: they stand over the columns below them
  const isOver = (r) => { const own = r.cells.filter((c) => c.pieces.some(shows)); return own.length > 0 && own.every((c) => c.column > 0 && c.columns > 1 && c.rows === 1 && !isValue(wordsOf(c.pieces).trim())) && r.cells.some((c) => c.column === 0 && c.columns === 1 && !c.pieces.some(shows)); };
  const isNamedRow = (r) => !!r && r.cells.some((c) => c.column === 0 && c.pieces.some(shows)) && behindFirst(r).filter((c) => isValue(wordsOf(c.pieces).trim())).length > 1;
  for (let i = head; head && i < grid.length; i++) {
    let end = i;
    while (end < grid.length && isOver(grid[end])) end++;
    if (end > i && isNamedRow(grid[end]) && (i === head || grid[i].ruled || grid[end].ruled || !isNamedRow(grid[i - 1]))) for (let k = i; k < end; k++) found.add(k);
    i = Math.max(i, end - 1);
  }
  return found;
}
function namesLater(grid, head, fonts) {
  if (head === 1 && isNamesOverValues(grid, 2)) return new Set(grid.keys().filter((i) => i && i % 2 === 0));
  const words = (r) => r.cells.map((c) => wordsOf(c.pieces).trim());
  const names = new Set(grid.slice(0, head).map(words).filter((w) => w.filter((x) => /\p{L}/u.test(x)).length > 1).map(String));
  const again = grid.map((r, i) => (i >= head && names.has(String(words(r))) ? i : -1)).filter((i) => i >= 0);
  // Wool | North | 2D | 2.5D below Milk | North | 2D | 2.5D: the names of the columns word for word, for another first name
  const behind = (r) => r.cells.filter((c) => c.column && c.pieces.some(shows)).map((c) => `${c.column} ${c.columns} ${wordsOf(c.pieces).trim()}`);
  const isOfNames = (own) => own.length > 1 && own.filter((w) => /^\d+ \d+ .*\p{L}/u.test(w)).length > 0.5 * own.length && new Set(own.map((w) => w.replace(/^\d+ /, ''))).size > 1;
  const columnNames = new Set(grid.slice(0, head).map(behind).filter(isOfNames).map(String));
  // the table of an operation has a | b at the top and in one of its rows, and the others are made of the same
  const ofHead = new Set([...columnNames].flatMap((own) => own.split(/,?\d+ \d+ /).filter(Boolean)));
  const isOfOperation = grid.some((r, i) => { const own = i >= head ? behind(r) : []; return own.length > 1 && !columnNames.has(String(own)) && own.filter((w) => ofHead.has(w.replace(/^\d+ \d+ /, ''))).length > 0.5 * own.length; });
  if (!isOfOperation) grid.forEach((r, i) => { if (i > head && i < grid.length - 1 && !again.includes(i) && columnNames.has(String(behind(r)))) again.push(i); });
  // between two lines and with one name of the head in its place: blank | Inst | Telescope | N below System | Inst | Sector | Cadence
  const isNamed = (r) => r.cells.some((c) => { const w = wordsOf(c.pieces).trim(); return w && grid.slice(0, head).some((h) => h.cells.some((d) => d.column === c.column && wordsOf(d.pieces).trim() === w)); });
  if (head) grid.forEach((r, i) => {
    const filled = words(r).filter(Boolean);
    // below (b) Lamp-post, as the names below (a) Power law at the top
    const isBelowTitle = head === 2 && [grid[0], grid[i - 1]].every((y) => y?.cells.length === 1 && y.cells[0].columns > 2 && y.cells[0].pieces.some(shows));
    if (i > head && isBelowTitle && r.ruled && grid[i + 1]?.ruled && filled.length > 2 && !filled.some((w) => /^[\u2212+-]?[\d.,]+(?!\p{L})/u.test(w))) again.push(i);
    else if (i > head && r.ruled && grid[i + 1]?.ruled && filled.length > 2 && filled.every((w) => /\p{L}/u.test(w) && !/\d/.test(w)) && new Set(filled).size === filled.length && isNamed(r)) again.push(i);
  });
  // blank | Task 3 over all the others, and below it Method | T | Rate, where the head has a Method too
  const isTitleBeside = (r) => { const own = (r?.cells || []).filter((c) => c.pieces.some(shows)); return own.length === 1 && own[0].column > 0 && own[0].columns > 1; };
  if (head) grid.forEach((r, i) => {
    const filled = words(r).filter(Boolean);
    if (i > head && !again.includes(i) && isTitleBeside(grid[i - 1]) && grid[i - 1].ruled && grid[i + 1]?.ruled && filled.length > 2 && filled.every((w) => /\p{L}/u.test(w) && !/^[\u2212+-]?[\d.,]/.test(w)) && new Set(filled).size === filled.length && isNamed(r)) again.push(i - 1, i);
  });
  // Later model | θ_a | θ_b | χ²/dof between two lines, where the head begins with Early model
  const kindOf = (r) => /\s(\p{L}{3,})$/u.exec(wordsOf(r?.cells[0]?.column === 0 ? r.cells[0].pieces : []).trim())?.[1];
  if (head && kindOf(grid[0])) grid.forEach((r, i) => {
    const filled = words(r).filter(Boolean);
    if (i > head && r.ruled && grid[i + 1]?.ruled && !again.includes(i) && kindOf(r) === kindOf(grid[0]) && filled.length > 2 && filled.every((w) => /\p{L}/u.test(w) && !/^[\u2212+-]?[\d.,]/.test(w))) again.push(i);
  });
  // blank | x(θ, φ) between two lines, under Shape | ρ(θ, φ): what the values below are instead
  const isBlank = (c) => !c || !c.pieces.some(shows);
  const nameless = head ? grid.filter((y, n) => n >= head && !(y.cells[0]?.column === 0 && !isBlank(y.cells[0]))).length : 0;
  for (let i = head + 1; nameless === 1 && i < grid.length - 1; i++) {
    const [first, ...others] = grid[i].cells;
    // no line above it where the head says nothing of these columns: Quantity alone at the top, and blank | Probe x | Probe y over their values
    const isOnlyName = others.length > 1 && others.every((c) => !grid.slice(0, head).some((h) => h.cells.some((d) => d.column === c.column && !isBlank(d))) && grid[i + 1].cells.some((d) => d.column === c.column && isValue(wordsOf(d.pieces).trim())));
    if ((grid[i].ruled || isOnlyName) && grid[i + 1].ruled && first?.column === 0 && first.columns === 1 && isBlank(first) && others.length > 0 && others.every((c) => c.columns === 1 && !isBlank(c) && !/\d/.test(wordsOf(c.pieces)) && wordsOf(c.pieces).trim().length < 30)) again.push(i);
  }
  // where a line follows each row, lines tell nothing: only a row of nothing but words is a head
  const least = grid.length > head + 2 && grid.slice(head + 1).every((r) => r.ruled) ? 1 : 0.5;
  // False negative | True negative in bold between lines, as the names at the top, and no cell of the others
  const isBold = (r) => { const cells = r.cells.filter((c) => c.pieces.some(shows)); return cells.length > 1 && cells.every((c) => isBoldCell(c, fonts) && /^\p{L}/u.test(wordsOf(c.pieces).trim())); };
  if (head === 1 && isBold(grid[0])) {
    const bold = [...grid.keys()].filter((i) => i > head && i < grid.length - 1 && isBold(grid[i]) && !isBold(grid[i + 1]) && !isBold(grid[i - 1]));
    if (bold.length && !grid.some((r, i) => i && !bold.includes(i) && r.cells.some((c) => isBoldCell(c, fonts)))) again.push(...bold);
  }
  const found = new Set(again);
  // where every row has a line above it, a line sets off nothing
  const body = grid.slice(head + 1);
  if (body.length > 3 && body.filter((r) => r.ruled).length > 0.7 * body.length) return found;
  // Later grain | 174 | what is kept: a number over numbers is a value, though in words around it
  const isNumber = (c) => !!c && /^[\u2212+-]?\d[\d.,]*%?$/.test(wordsOf(c.pieces).trim()) && !/^(19|20)\d\d$/.test(wordsOf(c.pieces).trim());
  const isOfValues = (i) => grid[i].cells[0]?.column === 0 && grid[i].cells[0].pieces.some(shows) && grid[i].cells.some((c) => c.column && isNumber(c) && [i - 1, i + 1].every((n) => !grid[n] || n < head || isNumber(grid[n].cells.find((d) => d.column === c.column))));
  // Way of payment | Full | Full | Full | Half: no head has one name for two columns side by side
  const saysTwice = (r) => r.cells.slice(1).some((c, k, all) => k && c.pieces.some(shows) && wordsOf(c.pieces).trim() === wordsOf(all[k - 1].pieces).trim());
  // South | Old | not measured, one cell over all that the next row has numbers in: it stands for them, and names no column
  const standsForAll = (i) => {
    const values = (grid[i + 1]?.cells || []).filter((c) => c.column && isNumber(c));
    return values.length > 1 && grid[i].cells[0]?.column === 0 && grid[i].cells[0].pieces.some(shows) && grid[i].cells.some((c) => c.columns > 1 && values.every((v) => v.column >= c.column && v.column < c.column + c.columns));
  };
  for (let i = head + 1; head && i < grid.length; i++) if (grid[i].ruled && !standsForAll(i) && namesColumns(grid, i, least) && !beginsGroup(grid, i) && !isOfValues(i) && !saysTwice(grid[i])) found.add(i);
  // the names over several of its columns each, in the row above
  for (const i of [...found]) for (let above = i - 1; above > head && spansColumns(grid[above], wordsOf(grid[0].cells[0]?.pieces || []).trim()) && !found.has(above); above--) found.add(above);
  // Goal q | by hand | by machine above Plot | Mean | (Std), laid out as the two rows at the top are
  const shapeOf = (r) => r.cells.filter((c) => c.pieces.some(shows)).map((c) => `${c.column} ${c.columns}`).join();
  const addAbove = (set) => {
    for (const i of [...set]) for (let k = 1; k < head; k++) {
      const [own, top] = [grid[i - k], grid[head - 1 - k]];
      if (i - k < head || set.has(i - k) || !top.cells.some((c) => c.columns > 1 && c.pieces.some(shows)) || shapeOf(own) !== shapeOf(top) || own.cells.some((c) => c.columns === 1 && isValue(wordsOf(c.pieces).trim()))) break;
      set.add(i - k);
    }
    return set;
  };
  return addAbove(wordShare(grid.filter((_, i) => i >= head && !found.has(i)).flatMap(behindFirst)) < 0.35 ? found : new Set(again));
}

/** Whether an alignment only puts characters over each other, as \ooalign and \d do. */
function isOneCharacter(pieces) {
  const text = pieces.filter((p) => isText(p) && p.x !== undefined);
  if (!text.length || text.length > 4 || text.length < pieces.filter(shows).length) return false;
  const size = maxOf(text.map((p) => p.size));
  const reach = (a, b) => maxOf(text.map(a)) - minOf(text.map(b));
  return reach((p) => p.x2, (p) => p.x) < 1.3 * size && reach((p) => p.y, (p) => p.y) < 0.9 * size;
}

/** Whether words stand beside an alignment in the same paragraph, as beside a \shortstack in a sentence. */
function standsInLine(builder, node, own) {
  let n = node.up;
  while (n && !'PCOI'.includes(n.kind)) n = n.up;
  if (n?.kind !== 'P') return false;
  const mine = new Set(own);
  const boxes = own.filter((p) => isText(p) && p.y !== undefined);
  const [top, bottom] = [maxOf(boxes.map((p) => p.y + p.size)), minOf(boxes.map((p) => p.y - p.size))];
  // authors beside each other have an alignment each
  const isFree = (p) => { for (let m = builder.tree.at[p.moment]; m && m !== n; m = m.up) if (m.kind === 'A') return false; return true; };
  return builder.under(n).some((p) => isText(p) && !mine.has(p) && isFree(p) && p.stream === boxes[0]?.stream && p.y < top && p.y > bottom && /\p{L}/u.test(p.text));
}

/** Whether a line of a cell goes on what the one above began: a sentence broken by hand. */
function goesOn(above, line) {
  const [a, b] = [textOf(above).trim(), textOf(line).trim()];
  const LINK = 'and|or|of|the|for|to|in|with|by';
  if (new RegExp(`(^|\\s)(${LINK})$`).test(a)) return true;
  return /^\p{Ll}/u.test(b) && !/[.:;?!]$/.test(a) && (a.split(/\s+/).length > 2 || a.endsWith(',') || new RegExp(`^(${LINK})\\s`).test(`${b} `));
}
/** The lines of a cell, each made as a paragraph, with those that go on joined. */
function joinLines(kids) {
  const out = [];
  for (const x of kids) {
    const above = out.at(-1);
    // C0: gate 0 | C1: gate 1 | width moved by 10: the third is about both
    const areLabelled = [above, out.at(-2)].every((y) => y?.role === 'P' && /^[^\s:]{1,20}:\s/.test(textOf(y).trim()));
    const first = x.role === 'P' && above?.role === 'P' && !areLabelled && goesOn(above, x) && firstText(x);
    if (!first) { out.push(x); continue; }
    first.space = true;
    out[out.length - 1] = { ...above, kids: [...above.kids, ...x.kids] };
  }
  return out;
}

/**
 * Where lines or gaps part the rows (TR) into groups with one name each, it is
 * the name of its whole group, whatever row it stands in: the last one, or
 * the middle. What is left over at the end may have no name.
 */
function nameGroups(rows) {
  const groups = [];
  rows.forEach((r, i) => { if (!i || r.closed || r.apart) groups.push([]); groups.at(-1).push(r); });
  if (!groups.some((g) => g.length > 1)) return;
  const nameOf = (group) => {
    const cells = group.map((r) => r.kids[0]);
    if (!cells.every((c) => c && c.columns === 1 && c.rows === 1 && c.scope !== 'Column')) return null;
    const names = cells.filter((c) => c.kids.length);
    return names.length === 1 && /\p{L}{2}/u.test(textOf(names[0])) && group.every((r) => r.kids.slice(1).some((c) => c.kids.length)) ? names[0] : null;
  };
  const names = groups.map(nameOf);
  const isRest = groups.length > 2 && groups.at(-1).every((r) => r.kids[0]?.role === 'TD' && r.kids[0].columns === 1 && r.kids[0].rows === 1 && !r.kids[0].kids.length);
  if (isRest) { groups.pop(); names.pop(); }
  if (!names.every(Boolean)) return;
  // the name of the only group stands at its middle, and each of its rows has something beside it; or in its first row, and each has a name
  const isInMiddle = ([group], [name]) => group.length > 2 && Math.abs(group.findIndex((r) => r.kids[0] === name) - (group.length - 1) / 2) < 1 && group.every((r) => r.kids[1]?.kids.length);
  const isAtTop = ([group], [name]) => group.length > 2 && group[0].kids[0] === name && group.every((r) => /\p{L}{2}/u.test(textOf(r.kids[1] || { kids: [] })) && r.kids.length > 2);
  if (groups.length < 2 && !isInMiddle(groups, names) && !isAtTop(groups, names)) return;
  groups.forEach((group, i) => {
    const own = group.find((r) => r.kids[0] === names[i]);
    [group[0].kids[0], own.kids[0]] = [names[i], group[0].kids[0]];
    Object.assign(names[i], { role: 'TH', scope: 'Row', rows: group.length });
    for (const r of group.slice(1)) r.kids.shift();
  });
}
/**
 * Lets the name of a group reach the line that ends the group, where the author
 * counted its rows short: \multirow{12} over 14. The rows it does not reach
 * have an empty cell there, and nothing on the page parts them from the others.
 */
function lengthenNames(rows) {
  const isName = (c) => c?.role === 'TH' && c.scope === 'Row' && c.columns === 1;
  if (!rows.some((r) => isName(r.kids[0]) && r.kids[0].rows > 1)) return;
  for (let i = 0; i < rows.length;) {
    const name = rows[i].kids[0];
    const from = i + (name?.rows || 1);
    i = from;
    if (!isName(name) || !name.kids.length || from >= rows.length) continue;
    let to = from;
    while (to < rows.length && !rows[to].closed && !rows[to].apart) to++;
    const missed = rows.slice(from, to);
    if (!missed.length || !missed.every(({ kids: [c, ...others] }) => c?.role === 'TD' && c.columns === 1 && c.rows === 1 && !c.kids.length && others.some((x) => x.kids.length))) continue;
    name.rows += missed.length;
    for (const x of missed) x.kids.shift();
    i = to;
  }
}

/** The same where the name of the group is typed in each of its rows, North | Upper | 1 and North | Lower | 2: the first alone does not tell which row it is. */
function nameRepeated(rows) {
  const own = rows.map((r) => r.kids).filter((cells) => cells.length > 2 && !cells.some((c) => c.scope === 'Column') && cells.some((c) => c.kids.length));
  const isOne = (c) => c?.columns === 1 && c.rows === 1;
  const said = own.map((cells) => cells.slice(0, 2).map((c) => textOf(c).trim()));
  if (own.length < 3 || !own.every(([a, b]) => a.role === 'TH' && isOne(a) && b.role === 'TD' && isOne(b)) || !said.every(([a, b]) => /\p{L}{2}/u.test(a) && /^\P{N}*\p{L}{2}/u.test(b) && b.length <= SENTENCE)) return;
  const groups = new Set(said.map(([a]) => a)).size;
  // each group in one piece, and each row told by both names together
  if (groups > said.length / 2 + 0.5 || said.filter(([a], i) => !i || a !== said[i - 1][0]).length !== groups || new Set(said.map(String)).size < said.length) return;
  if (own.filter((cells) => cells.slice(2).some((c) => /\d/.test(textOf(c)))).length < 0.6 * own.length) return;
  for (const [, name] of own) Object.assign(name, { role: 'TH', scope: 'Row' });
}

/** How many brackets are open at the end of some words. */
const openIn = (words) => { let n = 0; for (const c of words) if (/[([]/.test(c)) n++; else if (/[)\]]/.test(c) && n > 0) n--; return n; };
/** Whether the words of a cell stop where nobody stops: in brackets that the ones below close, in a word, or behind a sign that wants a second side. */
function breaksOff(words, below, isName) {
  const closes = [...below].findIndex((c) => /[)\]]/.test(c));
  if (openIn(words) && closes >= 0 && !/[([]/.test([...below].slice(0, closes).join(''))) return true;
  if (/\p{Ll}[-‐]$/u.test(words) && /^\p{Ll}{2}/u.test(below)) return true;
  return !isName && /[\p{L}\p{N})\]]\s*[=±∓≃≈∼≤≥×]$/u.test(words) && /^[\p{L}\p{N}(.]/u.test(below);
}
/**
 * Makes one row again of the lines an author broke it into by hand, each typed
 * as a row: a cell breaks off, "only in the def-", the one below goes on, and
 * the line has nothing where the row had nothing, or where it is done. What it
 * begins with has to go on: a name below a name is a row of its own.
 */
function joinBrokenRows(rows, words) {
  let last = null;
  for (const row of rows) {
    const own = row.kids;
    const above = last?.kids;
    const whole = last;
    last = row;
    if (!above || row.hasLine || row.apart || own.length !== above.length || own.length < 2 || ![...own, ...above].every((c) => c.columns === 1 && c.rows === 1 && c.scope !== 'Column')) continue;
    const filled = own.flatMap((c, i) => (c.kids.length ? [i] : []));
    if (!filled.length || filled.length === own.length || !filled.every((i) => above[i].kids.length && firstText(own[i]))) continue;
    const goesOn = (i) => breaksOff(textOf(above[i]).trim(), textOf(own[i]).trim(), !i);
    if (!goesOn(filled[0])) continue;
    for (const i of filled) {
      const [end, start] = [lastText([above[i]]), firstText(own[i])];
      const [head] = /[\p{L}\p{M}]+(?=[-‐]$)/u.exec(textOf(above[i]).trim()) || [];
      const [rest] = /^[\p{L}\p{M}]+/u.exec(textOf(own[i]).trim()) || [];
      const isCut = !!head && !!rest;
      start.space = !isCut;
      // def-inition, and well-known, both of which are words elsewhere: here each half is there once
      const isWord = (word) => (words.get(word.toLowerCase()) || 0) > 1;
      if (isCut && (words.has((head + rest).toLowerCase()) || !(isWord(head) && isWord(rest)))) end.soft = true;
      above[i].kids.push(...own[i].kids);
    }
    row.isJoined = true;
    last = whole;
  }
}

/** Joins a name typed on two lines, Trial 4 and below it heated | 9 | 3, where lines part all rows but these two. */
function joinNamesOfTwoLines(rows) {
  const filled = (r) => r.kids.filter((c) => c.kids.length);
  const isAlone = (r) => filled(r).length === 1 && r.kids[0].kids.length > 0 && r.kids[0].columns === 1 && r.kids[0].rows === 1 && r.kids.length > 1;
  const pairs = rows.flatMap((r, i) => (isAlone(r) && rows[i + 1] && !rows[i + 1].isBelowLine && !isAlone(rows[i + 1]) && rows[i + 1].kids.length === r.kids.length && rows[i + 1].kids[0].kids.length && filled(rows[i + 1]).length > 1 ? [i] : []));
  const parted = rows.filter((r, i) => i && !pairs.includes(i - 1));
  if (!pairs.length || parted.length < 2 || !parted.every((r) => r.isBelowLine)) return;
  for (const i of pairs) {
    const [name, rest] = [rows[i].kids[0], rows[i + 1].kids[0]];
    const start = firstText(rest);
    if (!start) continue;
    start.space = true;
    rest.kids.unshift(...name.kids);
    rows[i].isJoined = true;
    rows[i + 1].isBelowLine = true;
  }
}

/** Joins the second line an author gave a name by hand, Upper mill and below it (Oar) in a row with nothing else, with the row it belongs to. */
function joinBracketRows(rows) {
  for (let i = rows.length - 1; i > 0; i--) {
    const [[below, ...rest], [name, ...values]] = [rows[i].kids, rows[i - 1].kids];
    if (rows[i].closed || !below || !name || rest.some((c) => c.kids.length) || !values.some((c) => c.kids.length) || ![below, name].every((c) => c.columns === 1 && c.rows === 1 && c.scope !== 'Column')) continue;
    if (!/^\([^()]*\p{L}{2}[^()]*\)$/u.test(textOf(below).trim()) || !/\p{L}{2}/u.test(textOf(name)) || !firstText(below)) continue;
    firstText(below).space = true;
    name.kids.push(...below.kids);
    rows[i].isJoined = true;
  }
}

/** Makes names of the second column heads of their rows, where the first names groups of several rows: village | mill | 3 | 5; and those of the third, where the second names groups in these. */
function nameSeconds(rows) {
  nameRepeated(rows);
  for (const column of [1, 2]) nameWithin(rows, column);
}
function nameWithin(rows, column) {
  const found = [];
  /** Those of groups of one row: names where the others are. */
  const alone = [];
  const beside = new Map();
  const within = new Map();
  let isMissing = false;
  let block = 0;
  let isGrouped = false;
  /** For each column the row up to which the cell above reaches, and that cell. */
  const reach = [];
  for (const [i, { kids: cells }] of rows.entries()) {
    let at = 0;
    const starts = new Map();
    for (const c of cells) {
      while (reach[at]?.until > i) at++;
      starts.set(c, at);
      for (let k = 0; k < c.columns; k++) reach[at + k] = { until: i + (c.rows || 1), cell: c, from: i };
      at += c.columns;
    }
    // below other heads stand others
    if (cells.some((c) => c.scope === 'Column') || cells.length === 1) block++;
    if (cells.some((c) => c.scope === 'Column')) continue;
    const { cell: group, from, until } = reach[column - 1] || {};
    if (group?.role !== 'TH' || group.columns > 1 || until <= i) continue;
    if (group.rows > 1) isGrouped = true;
    const isAlone = group.rows === 1;
    if (from < i && reach[column]?.until > i && reach[column].from < i) continue;
    const name = cells.find((c) => starts.get(c) === column);
    const words = name ? textOf(name).trim() : '';
    if (!name || name.role !== 'TD' || name.columns > 1 || !/^\P{N}*\p{L}{2}/u.test(words) || words.length > SENTENCE || !cells.some((c) => starts.get(c) > column && /\d/.test(textOf(c)))) { if (isAlone) continue; if (/^[/–—-]$/.test(words)) { isMissing = true; continue; } return; }
    (isAlone ? alone : found).push(name);
    if (!isAlone) within.set(group, (within.get(group) || 0) + 1);
    const own = `${block} ${textOf(group).trim()}`;
    if (isAlone) beside.set(own, (beside.get(own) || new Set()).add(words));
  }
  // a dash where a name is missing: not where each group has one only, as a method has the place it was printed in
  if (isMissing && ![...within.values()].some((n) => n > 1)) return;
  // one name alone in the groups, and a row by itself is there twice with two names: Both over five rows has Press, Anna has Anna and then Press
  const isOneOfTwo = [...beside.values()].some((names) => names.size > 1);
  if (isGrouped && found.length && new Set((isOneOfTwo ? [...found, ...alone] : found).map(textOf)).size > 1) for (const c of [...found, ...alone]) Object.assign(c, { role: 'TH', scope: 'Row' });
}

/** Where groups are named beside their rows, a group of one row is named too: Soil over two rows, then Water, then Trees over two. */
function nameLoneGroups(rows) {
  const cells = [];
  let until = 0;
  rows.forEach(({ kids: [c] }, i) => { if (i >= until) { cells.push(c); until = i + (c.rows || 1); } });
  const isName = (c) => c.columns === 1 && /\p{L}{2}/u.test(textOf(c)) && textOf(c).trim().length <= SENTENCE;
  if (cells.filter((c) => c.rows > 1).length < 2 || !cells.every((c) => (c.rows > 1 ? c.role === 'TH' : isName(c)))) return;
  for (const c of cells) Object.assign(c, { role: 'TH', scope: 'Row' });
}

/** Whether the rows of a table have names is said of all or of none: with a head for the first of each group alone a listener takes the others for values. Looks at the first two columns, each by itself. */
function evenNames(rows) {
  const until = [];
  const columns = [[], []];
  rows.forEach(({ kids }, i) => {
    let at = 0;
    for (const c of kids) {
      while (until[at] > i) at++;
      if (columns[at] && c.columns === 1 && c.kids.length && c.scope !== 'Column') columns[at].push(c);
      for (let k = 0; k < c.columns; k++) until[at + k] = i + (c.rows || 1);
      at += c.columns;
    }
  });
  columns.forEach((cells, n) => {
    const heads = cells.filter((c) => c.role === 'TH');
    // a dash says that there is none
    const others = cells.filter((c) => c.role === 'TD' && !/^[\u2212–—/-]*$/.test(textOf(c).trim()));
    if (!heads.length || !others.length) return;
    const isName = (c) => { const words = textOf(c).trim(); return /\p{L}{2}/u.test(words) && !/^[\u2212+-]?[\d.,]+\s*(?:%|\p{L}{1,3})?$/u.test(words) && words.length <= SENTENCE; };
    // in the first column a number among them keeps no name from being one
    if (!n || others.every(isName)) { for (const c of others) if (isName(c)) Object.assign(c, { role: 'TH', scope: 'Row' }); return; }
    // one that spans several rows names its group in any case
    if (n && heads.every((c) => c.rows === 1)) for (const c of heads) { c.role = 'TD'; delete c.scope; }
  });
}

/** Makes names of the second column heads of their rows where the first one is blank beside most of them: | upper mill | 3 | 5. */
function nameBesideBlanks(rows) {
  const isBlank = (c) => c?.role === 'TD' && c.columns === 1 && c.rows === 1 && !c.kids.length;
  const own = rows.map((r) => r.kids).filter((cells) => cells.length > 2 && !cells.some((c) => c.scope === 'Column'));
  const beside = own.filter((cells) => isBlank(cells[0]) && cells.slice(1).some((c) => c.kids.length));
  const isName = (c) => c?.role === 'TD' && c.columns === 1 && c.rows === 1 && /^\P{N}*\p{L}{2}/u.test(textOf(c).trim()) && textOf(c).trim().length <= SENTENCE;
  const isNamed = (cells) => { const values = cells.slice(2).filter((c) => c.kids.length); return isName(cells[1]) && values.length > 0 && values.filter((c) => /\d/.test(textOf(c))).length > 0.5 * values.length; };
  // Old mill over the first two columns, and below it | by day | 3: what is moved in names its row, however few there are
  const isWide = (c) => c?.scope === 'Row' && c.columns === 2 && c.kids.length;
  const areParts = beside.length > 0 && rows.some((r) => isWide(r.kids[0])) && own.every((cells) => isWide(cells[0]) || isBlank(cells[0]));
  if ((!areParts && (beside.length < 2 || beside.length < 0.5 * own.length)) || !beside.every(isNamed)) return;
  // the same word in each row is no name
  const names = own.filter(isNamed).map((cells) => textOf(cells[1]).trim());
  if (!areParts && names.some((w, i) => w === names[i - 1])) return;
  for (const cells of own) if (isNamed(cells)) Object.assign(cells[1], { role: 'TH', scope: 'Row' });
}

/** Which rows of a grid stand further below the one before them than the others do. */
function setApart(grid) {
  const reach = grid.map((r) => { const all = r.cells.flatMap((c) => c.pieces.filter((p) => isText(p) && p.text && p.py !== undefined)); const large = maxOf(all.map((p) => p.size || 0)); const ys = all.filter((p) => (p.size || 0) > 0.85 * large || !large); return ys.length ? { stream: ys[0].stream, top: maxOf(ys.map((p) => p.py)), foot: minOf(ys.map((p) => p.py)) } : null; });
  const gaps = reach.map((r, i) => (i && r && reach[i - 1]?.stream === r.stream ? reach[i - 1].foot - r.top : NaN));
  const known = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  const usual = known[(known.length - 1) >> 1];
  grid.forEach((r, i) => { r.apart = gaps[i] > Math.max(1.3 * usual, usual + 3); });
}

/**
 * Extends a name in the first column over the `rows` (TR) below it that leave
 * the column blank, as a group's name stands beside its first row only, or an
 * estimate's beside it and not beside its error. Not in a table where any other
 * blank is met there: such a name may stand in the middle of its group, and at
 * the end alone a column may just be shorter.
 */
function spreadNames(rows) {
  const names = [];
  let covered = 0;
  nameGroups(rows);
  for (const { kids: cells, closed, apart } of rows) {
    if (covered-- > 0) continue;
    const [first, ...others] = cells;
    const isHead = cells.some((c) => c.scope === 'Column');
    if (isHead || first?.kids.length) {
      const isName = !isHead && first.columns === 1 && first.rows === 1 && !/^[\u2212-]?\d*\.\d/.test(textOf(first).trim()) && others.some((c) => c.kids.length);
      names.push({ cell: first, isName, below: [] });
      covered = first.rows - 1;
      continue;
    }
    if (closed || apart || !names.at(-1)?.isName) return;
    names.at(-1).below.push(cells);
  }
  if (!names.slice(0, -1).some((n) => n.below.length)) return;
  for (const { cell, isName, below } of names) {
    if (isName) Object.assign(cell, { role: 'TH', scope: 'Row', rows: 1 + below.length });
    for (const cells of below) cells.shift();
  }
}

/**
 * Makes one name of the two lines an author gave it, in a group between two
 * lines: AGB and below it (v = 30), beside the values of the first two rows.
 */
function joinBracketed(rows) {
  const groups = [];
  rows.forEach((r, i) => { if (!i || r.closed) groups.push([]); groups.at(-1).push(r); });
  const isTwo = (group) => {
    const cells = group.map((r) => r.kids[0]);
    if (group.length < 2 || !cells.every((c) => c?.columns === 1 && c.rows === 1 && c.scope !== 'Column')) return false;
    const [first, second, ...others] = cells.map((c) => textOf(c).trim());
    return /^\p{L}[^()]*$/u.test(first) && /^\(.*\)$/.test(second) && others.every((w) => !w);
  };
  // two rows alone may each have a name of their own
  if (!groups.some((g) => g.length > 2 && isTwo(g))) return;
  for (const group of groups.filter(isTwo)) {
    const [name, below] = group.map((r) => r.kids[0]);
    const start = firstText(below);
    if (start) start.space = true;
    Object.assign(name, { role: 'TH', scope: 'Row', rows: group.length, kids: [...name.kids, ...below.kids] });
    for (const r of group.slice(1)) r.kids.shift();
  }
}

/**
 * Makes one name of the two rows an author broke it over by hand, "Years of
 * work with" and "hay and straw", in a table with lines between its groups: the
 * second does not begin as a name does, and every other group has one name.
 */
function joinBroken(rows) {
  const groups = [];
  rows.forEach((r, i) => { if (!i || r.closed) groups.push([]); groups.at(-1).push(r); });
  if (groups.length < 2) return;
  let isBroken = false;
  for (const group of groups) {
    const cells = group.map((r) => r.kids[0]);
    if (!cells.every((c) => c?.columns === 1 && c.rows === 1 && c.scope !== 'Column') || !group.every((r) => r.kids.slice(1).some((c) => c.kids.length))) return;
    const [first, second, ...others] = cells.map((c) => textOf(c).trim());
    if (!/^\p{L}{2}/u.test(first) || others.some(Boolean)) return;
    if (!second) continue;
    if (!others.length || !/^\p{Ll}[\p{L}\s-]*$/u.test(second) || !/\p{L}$/u.test(first) || !firstText(cells[1])) return;
    isBroken = true;
  }
  if (!isBroken) return;
  for (const group of groups) {
    const [name, below] = group.map((r) => r.kids[0]);
    if (!below) continue;
    if (below.kids.length) firstText(below).space = true;
    Object.assign(name, { role: 'TH', scope: 'Row', rows: group.length, kids: [...name.kids, ...below.kids] });
    for (const r of group.slice(1)) r.kids.shift();
  }
}

/** What stands alone in a row between the two parts of a name: Gold, + and Silver below each other are one. */
const JOINS_NAMES = /^(?:[+&/]|and|or|und|oder|et|ou)$/;
/**
 * Makes one name of what an author typed over the rows (TR) of a group between
 * two lines, to have it in the middle: its parts with a sign or an "and"
 * between them, or what brackets say of it, and rows of the group with nothing
 * in the first column.
 */
function joinNames(rows, hasWords) {
  joinBracketed(rows);
  joinBroken(rows);
  for (let i = 0; i < rows.length;) {
    const next = rows.findIndex((r, k) => k > i && r.closed);
    const group = rows.slice(i, next < 0 ? rows.length : next);
    i += group.length;
    const cells = group.map((r) => r.kids[0]);
    if (!cells.every((c) => c?.columns === 1 && c.rows === 1 && c.scope !== 'Column')) continue;
    const names = cells.filter((c) => c.kids.length);
    const from = cells.indexOf(names[0]);
    // Maximum Weighted over Independent Set, which the paper has as one name elsewhere
    const whole = names.map((c) => textOf(c).trim()).join(' ');
    if (names.length > 1 && whole.split(/\s+/).length > 2 && names.every((c, n) => cells[from + n] === c && firstText(c) && /^\p{L}[\p{L}\s-]*$/u.test(textOf(c).trim())) && hasWords(whole)) {
      for (const c of names.slice(1)) firstText(c).space = true;
      Object.assign(cells[0], { role: 'TH', scope: 'Row', rows: group.length, kids: names.flatMap((c) => c.kids) });
      for (const r of group.slice(1)) r.kids.shift();
      continue;
    }
    const isOne = names.length > 2 && names.length < cells.length && names.every((c, n) => cells[from + n] === c && (n % 2 ? JOINS_NAMES.test(textOf(c).trim()) : /\p{L}{2}/u.test(textOf(c)) && firstText(c)));
    // South wind over (strong at night), with free rows above and below
    const isExplained = names.length === 2 && from > 0 && cells[from + 1] === names[1] && from + 2 < cells.length && /\p{L}{2}/u.test(textOf(names[0])) && /^\([^()]*(\([^()]*\)[^()]*)*\)$/.test(textOf(names[1]).trim()) && firstText(names[1]);
    if (!isExplained && (!isOne || names.length % 2 === 0)) continue;
    for (const c of names.slice(1)) firstText(c).space = true;
    Object.assign(cells[0], { role: 'TH', scope: 'Row', rows: group.length, kids: names.flatMap((c) => c.kids) });
    for (const r of group.slice(1)) r.kids.shift();
  }
}

/**
 * The second line of a name over several rows, typed as (32B) in a row further
 * down: it goes to the name. `asked`: the rows each cell was to span.
 */
function joinRests(rows, asked) {
  rows.forEach((r, i) => {
    const name = r.kids[0];
    const end = i + (asked.get(name) || 1);
    const at = i + (name?.rows || 1);
    const rest = rows[at]?.kids[0];
    if (at >= end || at === i + 1 || end > rows.length || name.scope !== 'Row' || rest?.columns !== 1 || rest.rows !== 1 || !/^\([^()]+\)$/.test(textOf(rest).trim()) || !firstText(rest)) return;
    const below = rows.slice(at + 1, end).map((x) => x.kids[0]);
    if (rows.slice(i + 1, end).some((x) => x.closed) || !below.every((c) => c?.columns === 1 && c.rows === 1 && !c.kids.length)) return;
    firstText(rest).space = true;
    Object.assign(name, { rows: end - i, kids: [...name.kids, ...rest.kids] });
    for (const x of rows.slice(at, end)) x.kids.shift();
  });
}

/** Whether the corner names what stands beside and what stands below it, b | a, and both are numbers, each there once. */
function namesBothWays(grid) {
  const [corner, ...heads] = grid[0].cells.map((c) => wordsOf(c.pieces).trim());
  const areNumbers = (list) => list.length > 1 && list.every((w) => /^[\u2212+-]?\d[\d.,]*$/.test(w)) && new Set(list).size === list.length;
  return /^\p{L}[\p{L}\d]{0,2}\s*[|∣/∖]\s*\p{L}[\p{L}\d]{0,2}$/u.test(corner) && grid[0].cells.every((c) => c.columns === 1) && areNumbers(heads) && areNumbers(grid.slice(1).map((r) => (r.cells[0]?.column === 0 ? wordsOf(r.cells[0].pieces).trim() : '')));
}

/** Whether a table may go over several pages, by the name of its environment. */
const isLong = (name) => /^(?:longtable\*?|xltabular)$/.test(name || '');
/** Whether an alignment is a part of such a table, also inside an environment of another name: deluxetable. */
const isInLong = (node) => { for (let n = node.up; n; n = n.up) if (n.kind === 'V' && isLong(n.text)) return true; return false; };

/** Whether a blank stands between two words of two letters and more. */
const hasTwoWords = (words) => { const from = words.search(/\p{L}{2}/u); const blank = from < 0 ? -1 : words.indexOf(' ', from); return blank >= 0 && /\p{L}{2}/u.test(words.slice(blank)); };
/** Whether the first column counts from the first row on, R1, R2, R3, beside words: then that row is one of those counted. */
function countsFromFirst(grid) {
  const labels = grid.map((r) => /^((?:\p{L}{1,4}[. ]?)?)(\d{1,3})[.:)]?$/u.exec(wordsOf(r.cells.find((c) => c.column === 0 && c.columns === 1)?.pieces || []).trim()));
  const [first] = labels;
  return !!first && labels.every((l, i) => l && l[1] === first[1] && Number(l[2]) === Number(first[2]) + i) && /^[01]$/.test(first[2]) && grid[0].cells.some((c) => c.column > 0 && hasTwoWords(wordsOf(c.pieces)));
}

/** Whether all rows have the same form, column by column, and one column holds more than a number: φ of A | [2d, 128, 64] and below it ρ of A | [128, 128, 1]. */
function isOneOfTheRows(grid) {
  const formOf = (c) => wordsOf(c.pieces).trim().replace(/(?<![\p{L}\p{N}])\p{L}\d{1,2}(?![\p{L}\p{N}])/gu, 'x').replace(/\d[\d.]*\p{L}?(?![\p{L}\p{N}])/gu, '0').replace(/(?<![\p{L}\p{N}])\p{L}(?![\p{L}\p{N}])/gu, 'x').replace(/0(?:,\s*0)+/g, '0');
  const forms = grid.map((r) => new Map(r.cells.filter((c) => c.pieces.some(shows)).map((c) => [c.column, formOf(c)])));
  const [first, ...others] = forms;
  // the last row may be shorter
  return others.length > 1 && others.every((own) => own.size > 1 && [...own].every(([column, form]) => first.get(column) === form)) && grid.every((r) => r.cells.every((c) => c.columns === 1)) && [...first].some(([column, form]) => column && /0/.test(form) && /[[({]/.test(form));
}

/** AB = p/m | CD = q/m, and so in every cell. */
const isOfEquations = (grid) => { const own = grid.flatMap((r) => r.cells.filter((c) => c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim())); return grid.length > 1 && own.length > 2 && own.every((w) => /^\S.*\s?=\s?\S/u.test(w) && !/\p{L}{4}/u.test(w)); };

/** Whether the first row heads nothing: a table of pictures, one of equations, or Input in a row of its own as Output is further down. */
function isNoHead(grid, head, builder) {
  const filled = grid.map((r) => r.cells.filter((c) => c.pieces.some(shows)));
  const wordsIn = (c) => wordsOf(c.pieces).trim();
  const cells = filled.flat();
  if (grid.length > 1 && cells.every((c) => !wordsIn(c)) && grid.some((r) => r.cells.some((c) => c.pieces.some((p) => isImage(p) || p.isSketch || p.kind === 'W' || p.kind === 'R')))) return true;
  if (head < 2 && isOfEquations(grid)) return true;
  // P over two rows with a = 1 and b = 2, and so Q below it: the first of several groups, and no cell over several columns
  const groups = grid.flatMap((r, i) => (r.cells[0]?.column === 0 && r.cells[0].rows > 1 && (!i || r.ruled) ? [i] : []));
  if (head > 1 && groups[0] === 0 && grid[0].cells[0].rows === head && groups[1] === head && groups.every((from, n) => grid[from].cells[0].rows === (groups[n + 1] ?? grid.length) - from) && cells.every((c) => c.columns === 1) && !cells.some((c) => c.column && isValue(wordsIn(c)))) return true;
  const isTitle = (i) => filled[i].length === 1 && filled[i][0].column === 0 && /\p{L}{2}/u.test(wordsIn(filled[i][0])) && grid[i + 1]?.ruled;
  return head === 1 && grid.length > 4 && grid[0].cells.length > 1 && isTitle(0) && grid.some((r, i) => i > 1 && i < grid.length - 1 && r.ruled && isTitle(i));
}

/** blank | Real | Guess | Range below the head, each of them over values, wherever lines are: a row that says nothing of itself names the columns. */
function isNamesBelowBlank(grid, head) {
  const row = grid[head];
  if (head < 1 || head > 3 || grid.length < head + 3 || row.cells[0]?.column !== 0 || row.cells[0].columns > 1 || row.cells[0].pieces.some(shows)) return false;
  // the name of a group that goes on is no blank
  if (grid.slice(0, head).some((r, i) => r.cells.some((c) => c.rows > 1 && i + c.rows > head))) return false;
  const own = row.cells.filter((c) => c.pieces.some(shows));
  const wordsIn = (c) => wordsOf(c?.pieces || []).trim();
  const isName = (w) => /\p{L}/u.test(w) && !isValue(w) && w.length < 40 && !/^(?:yes|no|true|false|n\/?a|none|open|closed)$/i.test(w);
  if (own.length < 2 || own.some((c) => c.columns > 1 || c.rows > 1) || own.filter((c) => isName(wordsIn(c))).length < 0.8 * own.length) return false;
  const below = grid.slice(head + 1);
  const isOverValues = (c) => { const all = below.map((r) => wordsIn(r.cells.find((d) => d.column === c.column))).filter(Boolean); return all.length > 1 && all.filter((w) => isValue(w) || isDash(w) || isRange(w)).length > 0.8 * all.length; };
  return own.filter(isOverValues).length > 0.7 * own.length && below.filter((r) => r.cells[0]?.column === 0 && r.cells[0].pieces.some(shows)).length > 0.6 * below.length;
}

/** Where the head ends when the first line of the table stands far below it: Product | Gain | Loss, three rows of their values, and then the line. Two rows of values one below the other are none of it. */
function cutAtValues(grid, head) {
  const isNamed = (r) => { const [first, ...others] = r.cells; const own = others.filter((c) => c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim()); return first?.column === 0 && first.pieces.some(shows) && own.length > 1 && own.every((w) => isValue(w) || isDash(w)) && own.some((w) => /\d[.,]\d|^[\u2212-]/.test(w)); };
  for (let i = 1; i + 1 < head; i++) if (isNamed(grid[i]) && isNamed(grid[i + 1])) return i;
  return head;
}

/** Where the head ends when its first line is not its last: units below the names, (1) | (2) | (3), names over values below a corner left blank, or a row with two lines below it where one stands above. */
function headGoesOn(grid, head) {
  const [row, next] = [grid[head], grid[head + 1]];
  if (isNamesBelowBlank(grid, head)) return head + 1;
  if (head < 1 || head > 2 || !row?.ruled || !next?.ruled || grid.length < head + 3) return head;
  // lines between all rows say nothing
  const body = grid.slice(head + 2);
  if (body.length > 1 && body.every((r) => r.ruled)) return head;
  const wordsIn = (c) => wordsOf(c?.pieces || []).trim();
  const at = (r, column) => r.cells.find((c) => c.column === column && c.columns === 1);
  if (row.cells.some((c) => c.columns > 1 || c.rows > 1) || grid[head - 1].cells.length !== row.cells.length) return head;
  const filled = row.cells.filter((c) => c.pieces.some(shows));
  if (filled.length < 2) return head;
  const [corner] = row.cells;
  const isNamed = !!wordsIn(corner);
  if (filled.length > 1 && filled.length === row.cells.length && filled.every((c, i) => wordsIn(c) === `(${i + 1})`)) return head + 1;
  const others = filled.filter((c) => c.column);
  const isOverValues = (c) => { const below = [next, ...body].map((r) => wordsIn(at(r, c.column))).filter(Boolean); return below.length > 1 && below.filter((w) => isValue(w) || isDash(w)).length > 0.7 * below.length; };
  const areWords = others.every((c) => /\p{L}|^[%‰#€$£°]$/u.test(wordsIn(c)) && !isValue(wordsIn(c)) && wordsIn(c).length < 30);
  // blank | kg/s | kW below Mill | Flow | Power; Guess | Up | Down below blank | Test | Seen
  if (areWords && others.filter(isOverValues).length > 0.7 * others.length && (!isNamed || !wordsIn(grid[head - 1].cells[0]))) return head + 1;
  // two lines also part Early model | θ and its values from Later model | φ: values have to follow
  const areValuesNext = next.cells.filter((c) => c.column && c.pieces.some(shows)).every((c) => isValue(wordsIn(c)) || isDash(wordsIn(c)));
  return areValuesNext && grid[head].lines === 1 && next.lines > 1 && !body.some((r) => r.lines > 1) && isNamed && wordsIn(grid[0].cells[0]) !== wordsIn(corner) ? head + 1 : head;
}

/** Whether the first row is one like all others and names nothing: numbers of the same form in every cell, and no line below it that the others lack. */
function isAllData(grid, said) {
  // a = 3.1 | q = 7.2 km, and so in each row
  if (!said && grid.length > 1 && grid.every((r) => r.cells.every((c) => /^\S{1,4}\s*[=≈<>≤≥]\s*[\u2212+-]?[\d.]/u.test(wordsOf(c.pieces).trim())))) return true;
  if (said || grid.length < 3 || new Set(grid.slice(1).map((r) => !!r.ruled)).size > 1) return false;
  if (countsFromFirst(grid) || isOneOfTheRows(grid)) return true;
  const forms = new Set(grid.flatMap((r) => r.cells.map((c) => wordsOf(c.pieces).replace(/\s+/g, '').replace(/\d+/g, '0'))));
  return forms.size === 1 && /0/.test([...forms][0]) && !/\p{L}/u.test([...forms][0]);
}

/** The column behind names of groups that says the same words for the rows of each, such as cutoff, energy and force: it names the rows too. -1: none. */
function quantityColumn(grid, head, columns) {
  const rows = grid.slice(head);
  const isMerged = (column) => rows.some((r) => r.cells.some((c) => c.column === column && c.rows > 1));
  let at = 0;
  while (at < columns - 1 && isMerged(at)) at++;
  const starts = rows.flatMap((r, i) => (r.cells.some((c) => c.column === 0 && c.rows > 1) ? [i] : []));
  if (!at || at >= columns - 1 || starts.length < 2) return -1;
  const [first, ...others] = starts.map((from, n) => rows.slice(from, starts[n + 1]).flatMap((r) => r.cells.filter((c) => c.column === at && c.columns === 1 && c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim())));
  const areNames = first.length > 1 && new Set(first).size === first.length && first.every((w) => /\p{L}/u.test(w));
  return areNames && others.every((group) => group.join('\n') === first.join('\n')) ? at : -1;
}

/** The second column, where the first is blank in the rows and the heads further down say nothing of it: 32 | 64 | 128 below Milk | North | South, and the same below Wool | North | South. -1 without one. */
function sizesAgain(grid, head, later) {
  const isBlank = (r, column) => !r.cells.some((c) => c.column <= column && c.column + c.columns > column && c.pieces.some(shows));
  if (!head || !later.size || ![...later].every((i) => isBlank(grid[i], 1))) return -1;
  const groups = [[]];
  for (let i = head; i < grid.length; i++) {
    if (later.has(i)) { if (groups.at(-1).length) groups.push([]); continue; }
    const own = grid[i].cells.find((c) => c.column === 1);
    if (!isBlank(grid[i], 0) || !own || own.columns > 1 || own.rows > 1) return -1;
    groups.at(-1).push(wordsOf(own.pieces).trim());
  }
  const [first] = groups;
  return groups.length > 1 && first.length > 1 && first.every((w) => /^\d+$/.test(w)) && new Set(first).size === first.length && groups.every((g) => String(g) === String(first)) ? 1 : -1;
}

/**
 * The columns of words left of the numbers that name the rows: the first, and each that tells apart what the others leave alike.
 * Single fruit | small | spring, and the same with large and autumn, has three; GPU beside a method that is there once is what the method has.
 */
function columnsOfNames(grid, head, later) {
  const columns = grid.reduce((n, r) => r.cells.reduce((m, c) => Math.max(m, c.column + c.columns), n), 0);
  const rows = [];
  const reach = [];
  grid.forEach((r, i) => {
    const filled = r.cells.filter((c) => c.pieces.some(shows));
    for (const c of r.cells) if (c.columns === 1 && (c.pieces.some(shows) || c.rows > 1)) reach[c.column] = { words: wordsOf(c.pieces).trim(), until: i + c.rows };
    // a title, or a line that parts two blocks
    if (i < head || later.has(i) || filled.length < 2) { if (i >= head) reach.length = 0; return; }
    const at = (column) => { const c = r.cells.find((y) => y.column === column); return c && c.pieces.some(shows) ? (c.columns === 1 ? wordsOf(c.pieces).trim() : null) : reach[column]?.words || ''; };
    rows.push(Array.from({ length: columns }, (_, column) => at(column)));
  });
  const said = (column) => rows.map((r) => r[column]).filter(Boolean);
  // 1k and 7B are so many
  const isNumber = (w) => isValue(w) || isDash(w) || isSign(w) || /^\d[\d.,]*\s?[kKMGTB]$/.test(w);
  const isOfNumbers = (column) => { const own = said(column); return own.length > 0 && own.filter(isNumber).length > 0.6 * own.length; };
  const isOfWords = (column) => {
    const own = said(column);
    return own.length > 0.7 * rows.length && own.filter((w) => /\p{L}/u.test(w) && !isNumber(w) && w.length <= SENTENCE && !/^(?:yes|no|true|false|ja|nein|oui|non|sí|si|sim|não)$/i.test(w)).length >= 0.7 * own.length;
  };
  const names = new Set([0]);
  // Setting over Q | 1.5: one name over the first columns says that they name the rows together, also where the second is of numbers
  const [lead] = head ? grid[head - 1].cells : [];
  if (lead?.column === 0 && lead.columns > 1 && lead.columns < columns - 1 && lead.pieces.some(shows) && !rows.some((r) => r.slice(0, lead.columns).includes(null)) && new Set(rows.map((r) => r.slice(0, lead.columns).join('\n'))).size === rows.length && new Set(rows.map((r) => r[0])).size < rows.length) return new Set(Array.from({ length: lead.columns }, (_, k) => k));
  if (rows.length < 3 || rows.some((r) => r[0] === null) || !isOfWords(0)) return names;
  const ofWords = [0];
  while (ofWords.length < columns && !isOfNumbers(ofWords.length) && isOfWords(ofWords.length)) ofWords.push(ofWords.length);
  if (!Array.from({ length: columns - ofWords.length }, (_, k) => ofWords.length + k).some(isOfNumbers)) return names;
  /** Whether a column differs between most rows that are alike in `others`, and many are: one method listed twice, with two places it was printed in, makes no names of the places. */
  const tellsApart = (column, others) => {
    let [alike, apart] = [0, 0];
    const twins = new Set();
    rows.forEach((r, i) => { for (const [n, y] of rows.slice(0, i).entries()) if (others.every((k) => r[k] === y[k])) { alike++; if (r[column] !== y[column]) { apart++; twins.add(i); twins.add(n); } } });
    return twins.size >= 0.5 * rows.length && apart >= 0.6 * alike;
  };
  for (const column of ofWords.slice(1)) if (tellsApart(column, ofWords.filter((n) => n !== column)) || tellsApart(column, ofWords.slice(0, column))) names.add(column);
  // Ash | 30% of the data | By hand: what stands between two names, and changes where the first stays, is one too
  const last = Math.max(...names);
  for (const column of ofWords.slice(1, last)) if (rows.some((r, i) => rows.slice(0, i).some((y) => r[0] === y[0] && r[column] !== y[column]))) names.add(column);
  return names;
}

const INDEX_HEADS = /^(#|no\.?|nr\.?|id|row#?|sys\.?#?|index|idx|serial|s\.?no\.?)$/i;

/** The first column when it only numbers the rows: a gapless count from 1, or from 0 over three rows, or a head that says so ("#", "No.", "Row", "Sys"), with two or more columns of data after it. Of other numbers only those name the rows that rise or fall from each row to the next (risesAtLeft()); everything else stays a value, as telling a value as a row's name is the worse fault. */
function indexColumn(grid, head, columns) {
  if (columns < 3) return -1;
  const body = grid.slice(head).map((r) => r.cells.find((c) => c.column === 0 && c.columns === 1)).filter((c) => c && c.pieces.some(shows));
  const vals = body.map((c) => wordsOf(c.pieces).trim());
  if (vals.length < 2) return -1;
  const ints = vals.map((v) => (/^\d+$/.test(v) ? parseInt(v, 10) : NaN));
  const counts = (ints[0] === 1 || (ints[0] === 0 && ints.length > 2)) && ints.every((n, i) => !Number.isNaN(n) && (i === 0 || n === ints[i - 1] + 1));
  const headCell = grid.slice(0, head).flatMap((r) => r.cells).find((c) => c.column === 0 && c.pieces.some(shows));
  const headWord = headCell ? wordsOf(headCell.pieces).replace(/\s+/g, '') : '';
  // A lone letter over 1, 2, 3 is a parameter: ξ, k, n.
  return (counts && !/^\p{L}$/u.test(headWord)) || INDEX_HEADS.test(headWord) ? 0 : -1;
}

/**
 * Whether the numbers of the first column say for what each row holds: Depth over 1 | 8 | 32, rising or falling without a break, with numbers alone behind them.
 * A column of results seldom rises from row to row, and never at the left of all others.
 * 2 where a number goes on below itself and the next column says which of its rows it is: 8 | D6 and blank | D4.
 */
function risesAtLeft(grid, head, later) {
  const wordsIn = (r) => { const c = r.cells.find((y) => y.column === 0); return c ? (c.columns === 1 && c.rows === 1 ? wordsOf(c.pieces).trim() : null) : ''; };
  const top = head ? grid[head - 1].cells.find((c) => c.column === 0) : null;
  let rows = grid.slice(head);
  // Average | 0.3 below a line at the end says so itself
  while (rows.length > 3 && /\p{L}{3}/u.test(wordsIn(rows.at(-1)) || '') && (rows.at(-1).ruled || /^(?:average|mean|total|sum|all|overall|mittel\p{L}*|summe|gesamt|moyenne|somme|media|promedio|totale?|suma|soma|média)\b/iu.test(wordsIn(rows.at(-1))))) rows = rows.slice(0, -1);
  if (!top || top.columns > 1 || !/[\p{L}#]/u.test(headOver(grid, head, 0)) || later.size || rows.length < 3) return false;
  const others = rows.map(behindFirst);
  const isOfNumbers = (least) => others.every((cells) => cells.length > 0) && others.flat().filter((c) => { const w = wordsOf(c.pieces).trim(); return isValue(w) || isDash(w) || isSign(w) || isRange(w) || /^\d+\s?\/\s?\d+$/.test(w); }).length > least * others.flat().length;
  // (0, 0) | (1, −1) | (2, 2), no two alike, say for what a row holds as a word does
  const all = rows.map(wordsIn);
  if (all.every((w) => w && /^[([{⟨][^)\]}⟩]*[)\]}⟩]$/.test(w)) && all.some((w) => /[,;]/.test(w)) && new Set(all).size === all.length) return 1;
  // a blank goes on with the number above, where the next column has another word
  const second = (r) => wordsOf(r.cells.find((c) => c.column === 1)?.pieces || []).trim();
  const own = rows.filter((r, n) => !(n && wordsIn(r) === '' && /\p{L}/u.test(second(r)) && second(r) !== second(rows[n - 1]))).map((r) => wordsIn(r) ?? '');
  // 0% (clean) | 10% | 50%
  const values = own.map((w) => w.replace(/^(\d[\d.,]*\s*%?)\s*\([^()]*\)$/, '$1')).map((w) => (/^[~≈≤≥<>]?\s*[\u2212+-]?\d[\d.,]*\s*(?:%|[kKM]|\p{L}{1,3})?$/u.test(w) ? parseFloat(w.replace(/\u2212/g, '-').replace(/,(?=\d{3})/g, '').replace(/[^\d.-]/g, '')) * (/k$/i.test(w) ? 1e3 : /M$/.test(w) ? 1e6 : 1) : NaN));
  if (own.length < 3) return false;
  const [up, down] = [1, -1].map((sign) => values.every((v, i) => !Number.isNaN(v) && (!i || sign * (v - values[i - 1]) > 0)));
  return (up || down) && isOfNumbers(own.length < rows.length ? 0.7 : 0.8) ? (own.length < rows.length ? 2 : 1) : false;
}

/** The words of the head over one column, also of a cell over all its rows; a title over several columns is none. */
const headOver = (grid, head, column) => grid.slice(0, head).flatMap((r) => r.cells).filter((c) => c.column === column && c.columns === 1).map((c) => wordsOf(c.pieces).trim()).filter(Boolean).join(' ');

/** Whether a number and the word behind it only together tell the rows apart, or the number is no result: Load over 10 | 10 | 20 beside Oak | Elm | Oak, and values behind them. */
function isNumberAndName(grid, head, later) {
  const rows = grid.slice(head).filter((_, i) => !later.has(i + head));
  const at = (r, column) => { const c = r.cells.find((y) => y.column === column); return c && c.columns === 1 && c.rows === 1 ? wordsOf(c.pieces).trim() : ''; };
  if (!head || rows.length < 3 || [0, 1].some((column) => !/\p{L}/u.test(headOver(grid, head, column)))) return false;
  const pairs = rows.map((r) => [at(r, 0), at(r, 1)]);
  if (!pairs.every(([a, b]) => isValue(a) && /\p{L}{2}/u.test(b) && !isValue(b) && b.length <= SENTENCE && !/^(?:yes|no|true|false)$/i.test(b))) return false;
  const values = rows.flatMap((r) => r.cells.filter((c) => c.column > 1 && c.pieces.some(shows)).map((c) => wordsOf(c.pieces).trim()));
  return new Set(pairs.map(String)).size === pairs.length && values.length >= rows.length && values.filter((w) => isValue(w) || isDash(w) || isSign(w) || isRange(w)).length > 0.8 * values.length;
}

const HOUSE = /(?<!\p{L})(?:universit|institut|school|college|department|dept|laborator|labs?(?!\p{L})|research|academy|hochschule|facult|cent(?:er|re)(?!\p{L})|inc(?!\p{L})|ltd|corp|gmbh|école|escuela|scuola|fakult)/iu;
const isPlace = (w) => /@/.test(w) || HOUSE.test(w);
/** Whether authors stand beside each other in a tabular: names in the first row, and below them a row of nothing but houses or addresses, one for each. Then each column is one of them. */
function areAuthorsBeside(grid, columns) {
  const end = grid.findIndex((r) => r.cells.length !== columns);
  const beside = end < 0 ? grid : grid.slice(0, end);
  if (columns < 2 || beside.length < 2 || !beside.every((r) => r.cells.every((c) => c.columns === 1 && c.rows === 1))) return false;
  const [names, ...others] = beside.map((r) => r.cells.map((c) => wordsOf(c.pieces).trim()));
  return names.every((w) => /\p{L}{2}/u.test(w) && !isPlace(w)) && others.some((own) => own.every((w) => /@/.test(w)) || own.every((w) => HOUSE.test(w)));
}

/** Tells the crosses among what a cell holds, `only`, in place. */
function tellCrosses(only) {
  // a × that has the cell to itself multiplies nothing: it stands beside check marks and says no
  if (only.length === 1 && only[0].role === 'Formula' && only[0].tree && only[0].alt === 'times') Object.assign(only[0], { alt: 'cross', mathml: mathml({ type: 'mo', text: '×', said: 'cross' }, false) });
  // × (Δ = −0.03) and 3600s ×: it says no as well; 2.5× is so many times
  only.forEach((x, i) => {
    if (only.length < 2 || x.role !== 'Formula' || !x.tree || x.alt !== 'times') return;
    const [before, after] = [only.slice(0, i), only.slice(i + 1)].map((list) => list.map(textOf).join('').trim());
    if ((!before || /\p{L}$/u.test(before)) && (!after || after.startsWith('('))) Object.assign(x, { alt: 'cross', mathml: mathml({ type: 'mo', text: '×', said: 'cross' }, false) });
  });
}

/** Whether names and their values stand beside each other in each row, from the first on: re | 293 | fa | 349 over mi | 329 | sol | 392. None of them is a head of its column. */
function isListOfPairs(grid) {
  const [first] = grid;
  const width = first?.cells.length;
  if (grid.length < 2 || width < 4 || width % 2 || !grid.every((r) => r.cells.every((c) => c.columns === 1 && c.rows === 1))) return false;
  const wordsIn = (c) => wordsOf(c.pieces).trim();
  // 0.7 m, 15 J
  const isAmount = (w) => isValue(w.replace(/\s*[\p{L}°%/]{1,6}$/u, ''));
  const isName = (w) => /\p{L}/u.test(w) && !isAmount(w) && w.length < 30;
  const pairs = grid.flatMap((r) => r.cells.flatMap((c, i) => (i % 2 ? [[wordsIn(r.cells[i - 1]), wordsIn(c)]] : []))).filter((p) => p.some(Boolean));
  const names = pairs.map(([name]) => name);
  return first.cells.every((c) => wordsIn(c)) && pairs.length > grid.length && pairs.every(([name, value]) => isName(name) && (isAmount(value) || isDash(value))) && new Set(names).size === names.length;
}

/** Whether every other row, from the first, names what stands below it: Question | Answer over two sentences, then First try | Second try over two more; or words over pictures. */
function headsInTurn(grid, fonts) {
  if (grid.length < 4 || grid.length % 2) return false;
  const hasPicture = (c) => c.pieces.some((p) => isImage(p) || (p.kind === 'W' && p.box));
  const filled = (r) => r.cells.filter((c) => c.pieces.some(shows) || hasPicture(c));
  const wordsIn = (c) => wordsOf(c.pieces).trim();
  const isDrawn = (c) => hasPicture(c) && wordsIn(c).length < 30;
  const isSaid = (c) => isSentence(c) || wordsIn(c).length > SENTENCE;
  const isName = (c) => c.columns === 1 && c.rows === 1 && /\p{L}/u.test(wordsIn(c)) && wordsIn(c).length < 40 && !isSentence(c) && !isValue(wordsIn(c)) && !hasPicture(c);
  const [names, parts] = [0, 1].map((rest) => grid.filter((_, i) => i % 2 === rest).map(filled));
  if (!names.every((r, i) => r.length > 1 && r.every(isName) && parts[i].length === r.length)) return false;
  return parts.flat().every(isDrawn) || (parts.flat().every(isSaid) && names.flat().every((c) => isBoldCell(c, fonts)) && !parts.flat().some((c) => isBoldCell(c, fonts)));
}

/** The alignment in a cell of which another one stands; undefined without one. */
function enclosing(node) {
  for (let n = node.up; n; n = n.up) if (n.kind === 'A') return n;
  return undefined;
}

/** The elements an alignment becomes: a Table, or its contents when it only places things. */
function table(builder, node) {
  const all = builder.under(node);
  builder.findSketches(node);
  if (!all.some(shows)) return [];
  // \cancel in the text lays its lines over the word with one
  if (all.every((p) => !isText(p) || STROKES.test(builder.record.fonts[p.font])) && all.some(isText)) return [leaf(all)];
  const filled = node.seq.filter((x) => x.kind === 'R').flatMap((r) => r.seq.filter((c) => c.kind === 'C' && builder.under(c).some(shows)));
  // a formula in a cell of its own is no sign made of several, however small
  if (isOneCharacter(all) && !(filled.length === 1 && hasFormula(filled[0]))) return [leaf(all)];
  const { rows, head: above, guessed } = readRows(builder, node);
  const grid = rows.filter((r) => r.cells);
  joinUnruled(grid);
  // the first column of a matrix that sets words line by line is left empty on purpose
  const isInMatrix = (n) => !!n && n.kind !== 'A' && ((n.kind === 'V' && n.text === 'matrix') || isInMatrix(n.up));
  // a head of one row, or of a table over several pages, belongs to rows that are not here
  if (grid.length > 1 && !isLong(builder.float?.name) && !isInMatrix(node.up)) dropEmptyColumns(grid);
  if (grid.length > 1) splitPairs(builder, grid);
  raiseCells(grid);
  setApart(grid);
  // what is said of a table is not said of the arrays in its cells
  const outer = enclosing(node);
  const heard = builder.source.headerOf(node.event, builder.event(node.to));
  const said = heard && outer && !(outer.event.file === node.event.file && heard.line > outer.event.line) ? null : heard;
  if (!said && !guessed) spreadTitles(grid, above);
  // Input | Question: Ada orders two loaves. What does she get back? says something and names no column
  const saysSo = grid.length > 1 && grid[0].cells.length === 2 && isSentence(grid[0].cells[1]) && wordsOf(grid[0].cells[1].pieces).length > SENTENCE;
  // \rowcolor{blue!30} before the first row, and none of that colour behind it
  const isColoured = () => {
    const next = grid[1]?.cells[0]?.node.event;
    if (!next) return false;
    const colours = (text) => [...text.matchAll(/\\rowcolor\s*(?:\[\w+\]\s*)?\{([^{}]*)\}/g)].map(([, name]) => name.trim());
    const [first, ...others] = colours(builder.source.between(node.event, next));
    return !!first && !others.length && !colours(builder.source.between(next, builder.event(node.to) || next)).includes(first);
  };
  const arePeers = !said && guessed && isListOfPeers(grid) && !isBoldHead(grid, builder.record.fonts);
  // Level | 95 %, in letters or on a ground that no other row has, names the shares below it
  const isOverShares = !said && areShares(grid) && (isSetApart(grid) || isColoured());
  const lined = isOverShares ? 1 : arePeers || (!said && saysSo) || isListOfValues(grid) || ((guessed || grid.slice(1).every((r) => r.ruled)) && isListOfSigns(grid) && !isBoldHead(grid, builder.record.fonts)) || (guessed && (isListOfSettings(grid) || (isListOfFacts(grid) && !isBoldHead(grid, builder.record.fonts)))) ? 0 : guessed ? spannedHead(grid, above) : deepHead(grid, above);
  // a table goes on from the page before without its head: values with their errors name no column
  const isMeasured = (r) => { const own = (r?.cells || []).slice(1).filter((c) => c.pieces.some(shows)); return own.length > 0 && own.every((c) => MEASURED.test(wordsOf(c.pieces).trim())); };
  const found = said ? Math.min(said.rows, grid.length) : (lined === 1 && isMeasured(grid[0]) && isMeasured(grid[1]) ? 0 : lined) || headUnderTitles(grid);
  // the name of a group of rows is no part of the head
  const group = said ? -1 : grid.findIndex((r, i) => i && i < found && r.cells.some((c) => i + c.rows > found));
  const columns = Math.max(0, maxOf(grid.map((r) => r.cells.reduce((n, c) => n + c.columns, 0))));
  // one name for each column, and below them the numbers of the first thing: a line that ends before the last column, as \cline{1-9}, has let these go for names
  const isFirstOfValues = !said && found === 2 && grid.length > 3 && grid[0].cells.length === columns && grid[0].cells.every((c) => c.columns === 1 && c.rows === 1 && c.pieces.some(shows)) && !holdsNumbers(grid[0]) && grid[1].cells.filter((c) => /^[\u2212+-]?\d+\.\d+%?$/.test(wordsOf(c.pieces).trim())).length > 1;
  const told = isFirstOfValues ? 1 : !said && found && (areBlocksAlike(grid, found) || areGroupsOfValues(grid, found) || areRowsParted(grid, builder.record.fonts)) ? 0 : !said && found > 1 && (isFirstOfBlocks(grid, found, columns) || isNamesOverValues(grid, found)) ? 1 : (isAllData(grid, said) ? 0 : group < 0 ? found : group) || (said ? 0 : isBoldHead(grid, builder.record.fonts) ? 1 : guessed && !above && !arePeers ? headByKind(grid, isColoured() || isSlantedHead(grid, builder.record.fonts)) : 0);
  // rows of names and rows of what they stand over, in turn
  const inParts = !said && headsInTurn(grid, builder.record.fonts);
  const arePairs = !said && isListOfPairs(grid);
  const head = said ? told : arePairs ? 0 : inParts ? 1 : isNoHead(grid, told, builder) ? 0 : headGoesOn(grid, cutAtValues(grid, told));
  raiseNames(grid, head, builder);
  const inTable = (cell) => {
    const made = contents(builder, cell);
    const kids = made.length ? joinLines(made) : drawnCell(builder, cell);
    const figures = cell.pieces.some(shows) ? [] : kids.flatMap((x) => [x, ...(x.kids || [])]).filter((x) => x.role === 'Figure' && x.picture.kind === 'drawing');
    const only = kids.length === 1 && kids[0].role === 'P' ? kids[0].kids : kids;
    tellCrosses(only);
    if (only.length === 1 && only[0].role === 'Formula' && only[0].alt === 'root') only[0].isCheck = true;
    if (figures.length === 1) figures[0].named = nameOfSign(cell.node.event.column ? builder.source.between(cell.node.event, builder.event(cell.node.to) || cell.node.event) : typedByCount(builder, cell.node));
    return kids;
  };
  const between = (r) => (r.loose ? builder.blocks(r.parts) : r.parts);

  // a list set as a table: a bullet or the next number in front of each row
  const labels = grid.map((r) => wordsOf(r.cells[0]?.pieces || []).trim());
  const isList = columns === 2 && grid.length > 1 && rows.length === grid.length && grid.every((r) => r.cells.length === 2 && r.cells[1].pieces.some(shows))
    && (labels.every((w) => /^[•◦▪‣▶►●■]$/.test(w)) || (!all.some(isRule) && labels.every((w, i) => w === `${i + 1}.`)) || (!all.some(isRule) && !said && areMarks(labels)));
  if (isList) {
    return [block('L', grid.map(({ cells: [label, words] }) => {
      const body = inTable(words);
      return block('LI', [block('Lbl', inTable(label).flatMap((x) => (x.role === 'P' ? x.kids : [x]))), block('LBody', body.every(isInline) ? [block('P', body)] : body)]);
    }))];
  }

  if (!said && !grid.some((r) => r.closed || r.ruled || r.under) && rows.length === grid.length && !builder.float && (areStatements(grid) || areLabelled(grid))) return statements(grid, inTable);

  const image = all.some(isImage);
  // a paper without headings, a letter, may have a table anywhere: then only what \maketitle typesets is front matter
  const byMaketitle = () => { const p = all.find(isText); return p.file === builder.maketitle.file && p.line >= builder.maketitle.line && p.line < builder.maketitle.line + 4; };
  // a table typed behind \maketitle, with a line below its head or with values beside its names, is no layout of authors
  const isTypedBehind = () => /\\begin\s*\{(?:long|x|super)?tab/.test(builder.source.lines(node.event.file)[node.event.line] || '') && node.from > builder.maketitle.moment
    && (node.event.file !== builder.maketitle.file || node.event.line > builder.maketitle.line)
    && ((found > 0 && !guessed && grid.length > 2) || (grid.length > 1 && grid.filter((r) => r.cells.slice(1).some((c) => isValue(wordsOf(c.pieces).trim()))).length > grid.length / 2));
  const inFrontMatter = !builder.float && builder.maketitle && all.some(isText) && (builder.firstHeading === Infinity ? byMaketitle() : node.from < builder.firstHeading) && !isTypedBehind();
  // front matter is laid out with tabulars (authors, affiliations), so it is read as text;
  // a label/value table there (MSC, Keywords) is a real table, not a layout, and keeps its rows.
  // Its first column is a label set apart from the value: bold, ended with a colon, or a
  // metadata key. An author block (name / affiliation, two people side by side) is none of these,
  // and telling it as a table is the worse fault, so it stays text.
  const METADATA_KEY = /^(keywords?|key words|phrases|msc|a?ms(\s|-)?(subject|class)|subject class|classification|pacs|jel|acm|ccs|received|revised|accepted|published|communicated|funding|grant|doi|orcid)\b/i;
  const isLabel = (c) => {
    const w = wordsOf(c.pieces).trim();
    const text = c.pieces.filter((p) => isText(p) && p.text);
    return text.length > 0 && (text.every((p) => isBoldPiece(p, builder.record.fonts)) || /:\s*$/.test(w) || METADATA_KEY.test(w));
  };
  const keyValueTable = columns === 2 && grid.length >= 2 && rows.length === grid.length
    && grid.every((r) => r.cells.length === 2 && r.cells[0].column === 0 && r.cells[0].columns === 1 && r.cells[0].pieces.some(shows) && r.cells[1].pieces.some(shows))
    && grid.every((r) => { const w = wordsOf(r.cells[0].pieces).trim(); return w.length <= 24 && w.split(/\s+/).length <= 4 && !/[.!?;]$/.test(w) && isLabel(r.cells[0]); });
  // \begin{matrix} &\text{A name:} &\text{and what it is} \end{matrix}, words set line by line in a cell
  const isIn = (n, name) => !!n && n.kind !== 'A' && ((n.kind === 'V' && n.text === name) || isIn(n.up, name));
  const isPlaced = isIn(node.up, 'matrix') && grid.every((r) => !r.cells.some((c) => c.column === 0 && c.pieces.some(shows)));
  // rules of inference beside and below each other, A ⊢ B over A ⊢ B ∨ C: none of them names a row or a column
  const isRuleCell = (c) => { const text = c.pieces.filter((p) => isText(p) && p.text && p.py !== undefined); return (wordsOf(text).match(/[⊢⊨⊩]/g) || []).length > 1 && c.pieces.some((p) => p.kind === 'R' && p.box && p.box[2] - p.box[0] > 5 * (p.box[3] - p.box[1]) && text.some((q) => q.py > p.box[3]) && text.some((q) => q.py < p.box[1])); };
  const shown = grid.flatMap((r) => r.cells).filter((c) => c.pieces.some(shows));
  const areRules = !said && shown.length > 1 && shown.filter(isRuleCell).length > 1 && shown.every((c) => isRuleCell(c) || c.columns >= columns);
  // a list of rules over several pages, with a caption and a head that comes again, is a table of one column
  const typedLong = columns < 2 && isLong(builder.float?.name) && builder.float.node ? builder.source.between(builder.float.node.event, builder.event(builder.float.node.to) || builder.float.node.event) : '';
  const isLongList = !outer && /\\caption(?![a-z])/.test(typedLong) && /\\end(?:first)?head(?![a-z])/.test(typedLong) && (typedLong.match(/\\\\/g) || []).length > 4;
  const placesOnly = (columns < 2 && !isLongList) || isPlaced || areRules || (inFrontMatter && !said && !keyValueTable) || (grid.length === 1 && !builder.float)
    || (image && (!all.some(isText) || (builder.float && /fig/.test(builder.float.name))));
  if ((columns < 2 || isPlaced) && standsInLine(builder, node, all)) {
    const inside = rows.flatMap((r) => (r.cells ? r.cells.flatMap((c) => {
      const flat = contents(builder, c).flatMap((x) => (x.role === 'P' ? x.kids : [x]));
      const first = flat.flatMap(piecesOf).find(isText);
      if (first) first.space = true;
      return flat;
    }) : r.parts.flatMap((x) => (x.role === 'P' ? x.kids : [x]))));
    if (inside.every(isInline)) return inside;
  }
  if (placesOnly && inFrontMatter && !said && areAuthorsBeside(grid, columns)) {
    const whole = rows.findIndex((r) => r.cells?.length !== columns);
    const beside = whole < 0 ? rows : rows.slice(0, whole);
    // names below houses are the next authors
    const arePlaces = (r) => !!r && r.cells.every((c) => isPlace(wordsOf(c.pieces)));
    const tiers = [];
    beside.forEach((r, i) => { if (!i || (arePlaces(beside[i - 1]) && r.cells.every((c) => !isPlace(wordsOf(c.pieces))) && arePlaces(beside[i + 1]))) tiers.push([]); tiers.at(-1).push(r); });
    return [...tiers.flatMap((tier) => [...Array(columns).keys()].flatMap((n) => tier.flatMap((r) => contents(builder, r.cells[n])))), ...(whole < 0 ? [] : rows.slice(whole)).flatMap((r) => (r.cells ? r.cells.flatMap((c) => contents(builder, c)) : between(r)))];
  }
  if (placesOnly) return rows.flatMap((r) => (r.cells ? r.cells.flatMap((c) => contents(builder, c)) : between(r)));

  const words = (cell) => wordsOf(cell.pieces);
  // a row may go on what the one above names, or be a note over the whole width
  // a title over a group of rows is no sentence
  const isNote = (c) => c.columns >= columns && words(c).length > (/[.;]$/.test(words(c).trim()) ? 45 : 90);
  const firsts = grid.slice(head).map((r) => r.cells[0]).filter((c) => c && c.pieces.some(shows) && !isNote(c));
  // Row \ Column in the corner says that the rows have names, even numbers
  const corner = head > 0 && grid[0].cells[0]?.column === 0 && (/\S\s*\\\s*\S/.test(words(grid[0].cells[0])) || (!said && head === 1 && namesBothWays(grid)));
  const isOfAKind = !said && head > 0 && (areOfAKind(grid[head - 1].cells) || areListsOfTwo(grid[head - 1].cells) || areListsApart(grid, head));
  // two boxes beside each other in one row
  // one row of values under its names: K = 128 names none of them
  const isOneOfValues = !said && head > 0 && grid.length === head + 1 && /^[^\p{L}]*\d|[=∼≈≤≥<>]/u.test(words(grid[head].cells[0] || { pieces: [] })) && grid[head].cells.length > 1;
  const isAlone = !head && grid.length === 1 && grid[0].cells.filter((c) => c.pieces.some(shows)).every((c) => /\p{L}{2}.*\s\S*\p{L}{2}/u.test(words(c)));
  // the entries of a diagram of boxes name nothing
  const isInBoxes = (n) => !!n && ((n.kind === 'V' && /^ytableau/.test(n.text)) || isInBoxes(n.up));
  const isOfBoxes = isInBoxes(node);
  // a name over four rows names four of them
  const isPart = (r) => { const [c, next] = r.cells; return !!next && c.column === 0 && !c.pieces.some(shows) && /\p{L}{2}/u.test(words(next)) && !isValue(words(next).trim()); };
  // and so do Old mill over two columns and its parts below: | by day | 3
  const parts = firsts.length && firsts.every((c) => c.columns === 2) ? grid.slice(head).filter(isPart).length : 0;
  const named = parts + firsts.reduce((n, c) => n + Math.max(1, c.rows || 1), 0);
  let namesRows = said ? said.column : isOfBoxes || arePeers || (!head && isOfEquations(grid)) ? false : corner || hasBoldNames(grid, head, builder.record.fonts) || (!isOfAKind && !isAlone && !isOneOfValues && named > 0.3 * (grid.length - head) && firsts.filter((c) => /\p{L}/u.test(words(c).replace(/\d[eE](?=[\u2212+-]?\d)/g, '0'))).length > 0.6 * firsts.length);

  // 400k steps in each row name none, nor do numbers of which some come again: the next column does, if its words differ
  const column = (n) => grid.slice(head).map((r) => { const c = r.cells.find((y) => y.column === n); return c && c.columns === 1 && c.rows === 1 ? words(c).trim() : ''; });
  const [firstOnes, nextOnes] = [column(0), column(1)];
  const isRepeated = !said && !corner && head > 0 && columns > 2 && grid.length - head > 1 && firstOnes.every((w) => /^[\u2212+-]?[\d.]/.test(w)) && new Set(firstOnes).size < firstOnes.length;
  const nameColumn = !isRepeated ? 0 : nextOnes.every(Boolean) && new Set(nextOnes).size === nextOnes.length && nextOnes.filter((w) => /^\p{L}{2}/u.test(w)).length > 0.6 * nextOnes.length ? 1 : -1;

  const later = said ? new Set() : inParts ? new Set([...grid.keys()].filter((i) => i && i % 2 === 0)) : laterHeads(grid, head, builder.record.fonts);
  const halves = arePairs ? 2 : said || !head ? 0 : partsBeside(grid[head - 1].cells, columns) || partsBeside(grid[0].cells, columns);

  // a table whose head begins with a title over the whole width has its later titles as heads too
  const isTitle = (c) => c?.columns >= columns && c.pieces.some(shows);
  // Case B --- and a sentence, as Case A --- and a sentence at the top, is no note
  const beginsBold = (c) => { const first = c.pieces.find((p) => isText(p) && p.text.trim()); return !!first && isBoldPiece(first, builder.record.fonts); };
  const isSaying = (c) => isSentence(c) || words(c).trim().length > SENTENCE;
  const kindOf = (c) => /^(\p{L}{3,})\s+(?:[A-Z]|\d{1,3}|[IVX]{1,5}|[a-z])(?![\p{L}\p{N}])/u.exec(c ? words(c).trim() : '')?.[1].toLowerCase();
  const isWhole = (r) => { const own = r?.cells.filter((c) => c.pieces.some(shows)) || []; return own.length === 1 && own[0].column === 0; };
  const titles = said || !head || !isTitle(grid[0].cells[0]) ? [] : [...grid.keys()].filter((i) => i && isWhole(grid[i]) && ((kindOf(grid[0].cells[0]) && kindOf(grid[i].cells[0]) === kindOf(grid[0].cells[0])) || (isTitle(grid[i].cells[0]) && later.has(i + 1) && [0, i].every((n) => beginsBold(grid[n].cells[0])))));
  // the names of the columns below each of them are heads as well
  const namesOf = (i) => (grid[i + 1] || { cells: [] }).cells.map((c) => words(c).trim()).join(' | ');
  if (titles.length && /\p{L}/u.test(namesOf(0)) && !grid[1].cells.some((c) => isSaying(c) || isTitle(c)) && titles.every((i) => namesOf(i) === namesOf(0))) for (const i of [0, ...titles]) later.add(i + 1);
  // rows of nothing but sentences; a question before its number names the row
  const ofWords = grid.filter((_, i) => i >= head && !later.has(i) && !titles.includes(i)).map((r) => r.cells.filter((c) => c.pieces.some(shows))).filter((own) => own[0]?.column === 0 && !isNote(own[0]) && /\p{L}/u.test(words(own[0])));
  // of two columns of sentences none names the other, whatever stands behind them; nor where one head stands for both
  const isForTwo = head > 0 && columns > 2 && !grid[head - 1].cells.some((c) => c.column === 1 && c.pieces.some(shows)) && grid[head - 1].cells.some((c) => c.column === 0 && c.pieces.some(shows)) && ofWords.every((own) => own[1]?.column === 1);
  const saysInRows = ofWords.filter((own) => own.length > 1 && (own.every(isSaying) || (own.length > 2 && isSaying(own[0]) && (isForTwo || isSaying(own[1]))))).length > 0.5 * ofWords.length;
  if (!said && (saysInRows || inParts)) namesRows = false;
  const isTitled = !said && head > 0 && isTitle(grid[0].cells[0]);

  // In the hills and In the vale over the rows of years below each of them: titles, though 2019 names no row
  const over = said || namesRows ? [] : [...grid.keys()].filter((i) => i >= head && isWhole(grid[i]) && isTitle(grid[i].cells[0]));
  const areGroups = over.length > 1 && over.every((i, n) => i < (over[n + 1] ?? grid.length) - 1 && !isSaying(grid[i].cells[0]) && /^\P{N}*\p{L}{2}/u.test(words(grid[i].cells[0])));

  const quantities = quantityColumn(grid, head, columns);
  const rising = !said && !halves && !namesRows && !isOfBoxes && !arePeers && risesAtLeft(grid, head, later);
  const counted = said || inParts ? -1 : indexColumn(grid, head, columns);
  const isPaired = !said && !halves && !namesRows && !isOfBoxes && !arePeers && counted < 0 && isNumberAndName(grid, head, later);
  const rowIndex = rising || isPaired ? 0 : counted;
  const sizes = said || halves ? -1 : rising === 2 || isPaired ? 1 : sizesAgain(grid, head, later);
  const names = said || halves || !head || isOfBoxes || arePeers || nameColumn ? new Set() : columnsOfNames(grid, head, later);
  // a dash says that there is no name
  const isLaterName = (c) => c.column > 0 && names.has(c.column) && !/^\s*[/\u2212–—-]\s*$/.test(words(c));

  /** Without the attack | 48.4% | 39.2% between the titles and the names: values, though above the names. Layers | 2 | 4 names what stands below. */
  const isOfValues = (i) => !said && i > 0 && i < head - 1 && holdsNumbers(grid[i]) && grid[i].cells.some((c) => c.column && /[.,]\d+%?$|%$/.test(words(c).trim()));
  /** For each column the row up to which a cell from above reaches. */
  const covered = [];
  const asked = new Map();
  const body = grid.map((r, i) => {
    const cells = [];
    let used = 0;
    for (const c of r.cells) {
      const kids = inTable(c);
      if (covered[c.column] > i && !kids.length) { used += c.columns; continue; }
      const isHead = (i < head && !isOfValues(i)) || later.has(i);
      // an author may ask for more rows than the group has: the next cell with something in it ends the span
      const next = grid.findIndex((y, k) => k > i && y.cells.some((z) => z.column < c.column + c.columns && z.column + z.columns > c.column && z.pieces.some(shows)));
      const spans = Math.min(c.rows + (i < head || !isShortByOne(grid, i, c) ? 0 : 1), (i < head ? head : grid.length) - i, next < 0 ? Infinity : next - i);
      if (spans > 1) for (let k = 0; k < c.columns; k++) covered[c.column + k] = i + spans;
      // last rows over the whole width name nothing: notes, the translation under a gloss
      const ends = c.columns > 1 && grid.slice(i).every((x) => x.cells[0]?.columns >= columns);
      const scope = isHead || (isTitled && !namesRows && isTitle(c) && !isNote(c) && !ends) || titles.includes(i) ? 'Column' : areGroups && over.includes(i) ? 'Row' : (c.namesBlock || c.column === sizes || isLaterName(c)) && !isHead && c.columns === 1 && c.pieces.some(shows) && grid[i].cells.filter((y) => y.pieces.some(shows)).length > 1 ? 'Row' : (c.column === (isPaired ? 0 : nameColumn) || (halves && c.column % halves === 0) || c.column === quantities || (halves && quantities >= 0 && c.column % halves === quantities)) && (namesRows || spans > 1 || c.column === rowIndex || (halves && rowIndex >= 0 && c.column % halves === rowIndex)) && kids.length && !isNote(c) && !ends ? 'Row' : undefined;
      cells.push(block(scope ? 'TH' : 'TD', kids.length === 1 && kids[0].role === 'P' ? kids[0].kids : kids, { columns: c.columns, rows: spans, scope }));
      asked.set(cells.at(-1), c.rows);
      used += c.columns;
    }
    for (; used < columns; used++) if (!(covered[used] > i)) cells.push(block('TD', [], { columns: 1, rows: 1 }));
    return block('TR', cells, { closed: r.closed, apart: r.apart, hasLine: r.closed || r.ruled || !!r.under, isBelowLine: !!r.ruled || !!r.under });
  });
  if (builder.source.uses('pgfplotstable')) joinDecimals(body, head);
  joinDecimals(body, head, isPartedByHand);
  const others = rows.filter((r) => !r.cells).flatMap(between);
  const isCaption = (x) => x.role === 'Caption';
  const namesNone = (!!said && !said.column) || isOfAKind;
  // what a table is, and no count of its cells, says whether a column names its rows
  const areNamesSettled = arePairs || namesNone || isOfBoxes || arePeers || saysInRows || inParts || isAlone || isOneOfValues || (!head && isOfEquations(grid)) || isAllData(grid, said);
  const made = block('Table', body, { head, answer: said, hasBoldHead: head > 0 && grid.slice(0, head).every((r) => r.cells.every((c) => !c.pieces.some(shows) || isBoldCell(c, builder.record.fonts))), said: !!said, event: node.event, namesNone, areNamesSettled, alternates: inParts || (head === 1 && isNamesOverValues(grid, 2)), hasFrames: /\\(fbox|framebox|boxed)(?![A-Za-z])/.test(builder.source.between(node.event, builder.event(node.to) || node.event)) });
  // the parts of a table over several pages are not together yet
  joinBrokenRows(body.slice(head), builder.source.words());
  joinBracketRows(body.slice(head));
  joinNamesOfTwoLines(body.slice(head));
  for (let i = body.length - 1; i >= 0; i--) if (body[i].isJoined) body.splice(i, 1);
  if (!namesNone && !isLong(builder.float?.name)) { joinRests(body.slice(head), asked); joinNames(body.slice(head), (words) => builder.source.hasWords(words)); lengthenNames(body.slice(head)); spreadNames(body.slice(head)); nameSeconds(body.slice(head)); nameBesideBlanks(body.slice(head)); evenNames(body.slice(head)); }
  if (!said && isOfAKind) nameLoneGroups(body.slice(head));
  made.isWithoutHead = !head && !said && !arePairs && !isOfBoxes && !isListOfValues(grid) && !isListOfNames(grid);
  if (made.isWithoutHead) builder.notes.push({ kind: 'table', same: 'head', text: 'No header row was recognised in this table. If it has none, write the comment line % !header = none above it', element: made, event: node.event });
  const captions = others.filter(isCaption);
  // a class that sets its caption as a row calls for it with nothing, and for the later pages with "(continued)"
  const called = (builder.float?.node ? builder.captionsIn(builder.float.node) : []).filter((w) => w.length > 3 && !CONTINUED.test(w));
  const isCalled = (x) => called.some((w) => letters(textOf(x)).endsWith(w));
  const typed = captions.length || (called.length && !isCalled(made.kids[0]) && !(made.kids[1] && isCalled(made.kids[1]))) ? null : numberAbove(made, columns, isLong(builder.float?.name) || isInLong(node));
  return [...captions, ...(typed ? [typed] : []), ...(!said && !all.some(isRule) ? picturesIn(made) || [made] : [made]), ...others.filter((x) => !isCaption(x))];
}

/** TABLE 2 over the whole width and the words below it, in one cell or two, typed as the first rows of a table, or set so by its class: they are taken from it as its caption. */
function numberAbove(table, columns, isPart) {
  const isWhole = (r) => r?.kids.length === 1 && r.kids[0].columns >= columns && columns > 1;
  const [first, second] = table.kids;
  if (!isWhole(first)) return null;
  const lines = first.kids[0].kids.filter((x) => x.role === 'P');
  const inOne = lines.length > 1 && lines.length === first.kids[0].kids.length;
  const number = inOne ? lines[0] : first.kids[0];
  const words = inOne ? lines.slice(1) : isWhole(second) ? [second.kids[0]] : [];
  if (!/^\s*(?:table|tabelle|tableau|tabla|cuadro|tabela|tabella)\s*(?:\d+(?:\.\d+)*|[IVXL]+)[.:]?\s*$/iu.test(textOf(number)) || !words.length || !words.every((x) => /\p{L}{3}/u.test(textOf(x)) && !CONTINUED.test(textOf(x)) && x.kids.every(isInline))) return null;
  const rows = inOne ? 1 : 2;
  // the head of a table over several pages is a part by itself
  if (isPart ? table.kids.length <= rows : table.head <= rows || table.kids.length < rows + 2) return null;
  for (const x of words) { const next = firstText(x); if (next) next.space = true; }
  const moment = firstText(number)?.moment;
  table.kids.splice(0, rows);
  table.head = Math.max(0, table.head - rows);
  return block('Caption', [...(number.kids.length ? number.kids : []), ...words.flatMap((x) => x.kids)], { caption: moment });
}

/** pgfplotstable sets the digits behind the point in a column of their own (dec sep align): one column to a reader. */
const isParted = ([a, b]) => /^[\u2212+-]?\d*$/.test(textOf(a)) && /^([.,]\d*)?$/.test(textOf(b));
/** The same typed by hand, r@{.}l and r@{ $\pm$ }l: 12. | 5 and 3 ± | 0.4. */
const isPartedByHand = ([a, b]) => (/^[\u2212+-]?\d[\d,]*\s*(?:[.,]|±|\+\/[\u2212-])$/.test(textOf(a).trim()) && /^\d/.test(textOf(b).trim())) || (!textOf(a).trim() && !textOf(b).trim());
function joinDecimals(rows, head, areParts = isParted) {
  const cellAt = (row, column) => { let at = 0; for (const c of row.kids) { if (at === column) return c; at += c.columns || 1; } return null; };
  const width = maxOf(rows.map((r) => r.kids.reduce((n, c) => n + (c.columns || 1), 0)));
  for (let k = 0; k + 1 < width; k++) {
    const pairs = rows.slice(head).map((r) => [cellAt(r, k), cellAt(r, k + 1)]);
    if (!pairs.length || !pairs.every(([a, b]) => a && b && a.columns < 2 && b.columns < 2 && areParts([a, b])) || !pairs.some(([, b]) => textOf(b))) continue;
    // two columns with a name each are two
    if (areParts === isPartedByHand && rows.slice(0, head).some((r) => { const [a, b] = [cellAt(r, k), cellAt(r, k + 1)]; return a && b && a.columns < 2 && textOf(a).trim() && textOf(b).trim(); })) continue;
    for (const r of rows) {
      const cell = cellAt(r, k);
      if (!cell) continue;
      if (cell.columns > 1) { cell.columns--; continue; }
      const next = cellAt(r, k + 1);
      if (!next) continue;
      const first = piecesOf(next).find(isText);
      if (first) first.space = areParts === isPartedByHand && !/[.,]\s*$/.test(textOf(cell));
      append(cell.kids, next.kids);
      r.kids.splice(r.kids.indexOf(next), 1);
    }
  }
}

/** What lays a cell of tabularray out and is no content of it. */
const LAYOUT = /\\(?:Set(?:Cell|Row|Column|Hline|Vline)s?|cline|cmidrule|midrule|toprule|bottomrule|hline|specialrule|addlinespace|pagebreak|nopagebreak)\*?\s*(?:\[[^\]]*\]|\([^)]*\)|\{[^{}]*\})*/g;
const GROUP = '\\{(?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*\\}';
/** The options and the columns behind \begin{tblr}. */
const SPECIFICATION = new RegExp(`^[^[{]*(?:\\[(?:[^[\\]{}]|${GROUP})*\\]\\s*)?${GROUP}`);
const MOST_SPANNED = 100;

/** The source of a tabularray as rows of cells: { empty, columns, rows }. */
function typedCells(text) {
  const rows = [[]];
  let cell = '';
  let depth = 0;
  const end = () => {
    const span = /\\SetCell\s*\[([^\]]*)\]/.exec(cell)?.[1] || '';
    const spanned = (is) => Math.max(1, Math.min(MOST_SPANNED, Number(is.exec(span)?.[1] || 1)));
    if (!rows[rows.length - 1].length && /\\(?:[hH]line|cline|hdashline|hdottedline)(?![A-Za-z])/.test(cell)) rows[rows.length - 1].hasLine = true;
    rows[rows.length - 1].push({ words: cell.replace(LAYOUT, '').trim(), empty: !cell.replace(LAYOUT, '').trim(), columns: spanned(/(?:^|[,\s])c\s*=\s*(\d+)/), rows: spanned(/(?:^|[,\s])r\s*=\s*(\d+)/) });
    cell = '';
  };
  for (const [token, inner] of text.matchAll(/\\(begin|end)\s*\{[^{}]*\}|\\[\s\S]|[\s\S]/g)) {
    if (token === '{' || inner === 'begin') depth++;
    else if (token === '}' || inner === 'end') depth--;
    if (depth < 0) break;
    if (!depth && token === '&') end();
    else if (!depth && token === '\\\\') { end(); rows.push([]); } else cell += token;
  }
  if (cell.replace(LAYOUT, '').trim() || rows[rows.length - 1].length) end();
  return rows.filter((r) => r.length && !(r.length === 1 && r[0].empty));
}

/** Whether an environment is one of tabularray, by any name: each cell is set in one of the same inner kind. */
const isTabularray = (node, source) => /^(long|tall)?tblr\*?$/.test(node.text) || (/^(?:booktabs|(?:long|tall)tabs)$/.test(node.text) && !!source?.uses('tabularray')) || node.seq.some((x) => x.kind === 'V' && x.text === 'tblrNoHyper');

/** Spans said once for the table: cell{1}{2}={c=2}{…} in the options of \begin{tblr}. */
function spanTyped(grid, options) {
  for (const [, row, column, how] of options.matchAll(/\bcell\s*\{(\d+)\}\s*\{(\d+)\}\s*=\s*\{([^{}]*)\}/g)) {
    const cell = grid[row - 1]?.[column - 1];
    if (!cell) continue;
    const spanned = (is, limit) => Math.max(1, Math.min(limit, Number(is.exec(how)?.[1] || 1)));
    cell.columns = Math.max(cell.columns, spanned(/(?:^|[,\s])c\s*=\s*(\d+)/, MOST_SPANNED));
    cell.rows = Math.max(cell.rows, spanned(/(?:^|[,\s])r\s*=\s*(\d+)/, MOST_SPANNED));
  }
}

/** How many of the first rows are heads, by what is typed; 0 when nothing sets them apart. */
function typedHead(grid, options, text) {
  const said = /\browhead\s*=\s*(\d+)/.exec(options);
  if (said) return Number(said[1]);
  const rule = /\\midrule/.exec(text);
  if (rule) {
    const rows = typedCells(text.slice(0, rule.index)).length;
    // the names of the columns stand below a title over all of them
    const next = rows === 1 && grid[0][0].columns >= grid[0].length && /\\midrule/.exec(text.slice(rule.index + 9));
    return next && typedCells(text.slice(rule.index + 9, rule.index + 9 + next.index)).length === 1 ? 2 : Math.min(MAX_HEAD, rows);
  }
  if (!/[hv]lines?|[hv]border|\brow\s*\{1/.test(options) && !/\\(hline|cline|toprule|Set(Row|Hline))/.test(text)) return 0;
  const [first] = grid;
  return first.some((c) => c.rows > 1) ? maxOf(first.map((c) => c.rows)) : 1;
}

/**
 * The cells as they lie on the page: each as { element, columns, rows }, null
 * for an empty one. For tables whose source is made by a command. They are set
 * row by row from left to right.
 */
function laidOut(cells) {
  const box = (x) => {
    const own = piecesOf(x).filter((p) => shows(p) && p.x !== undefined);
    if (!own.length) return null;
    return { element: x, x0: minOf(own.map((p) => p.x)), x1: maxOf(own.map((p) => p.x2)), y: own[0].y, size: own[0].size, stream: own[0].stream };
  };
  const boxes = cells.map(box);
  if (boxes.length < 4 || boxes.includes(null)) return null;
  const rows = [];
  boxes.forEach((b, i) => { if (!i || b.x0 <= boxes[i - 1].x1 || b.stream !== boxes[i - 1].stream) rows.push([]); rows.at(-1).push(b); });
  if (rows.length < 2) return null;
  const columns = rows.reduce((a, b) => (b.length > a.length ? b : a)).map((b) => [b.x0, b.x1]);
  const meets = (b) => columns.flatMap(([x0, x1], k) => (b.x0 < x1 && b.x1 > x0 ? [k] : []));
  for (const b of rows.flat()) { const own = meets(b); if (own.length === 1) { const c = columns[own[0]]; c[0] = Math.min(c[0], b.x0); c[1] = Math.max(c[1], b.x1); } }
  return rows.map((r) => {
    const out = columns.map(() => null);
    for (const b of r) {
      const own = meets(b);
      if (own.length) out[own[0]] = { elements: [b.element], columns: own.length, rows: 1, empty: false };
    }
    return out.map((c) => c || { empty: true, columns: 1, rows: 1 });
  });
}

/** What stands before and behind the cells: the caption, once, and the notes; the words for pages on which the table goes on say nothing. */
function besideCells(extra, options) {
  const caption = letters(plain(utf8(/\bcaption\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(options)?.[1] || '')));
  const marks = new Set([...options.matchAll(/\bnote\s*\{([^{}]*)\}/g)].map((m) => m[1].trim()));
  const drop = (pieces) => { for (const p of pieces) p.repeated = true; };
  const captions = [];
  const notes = [];
  for (const x of extra) {
    if (x.role === 'Caption') { captions.push(x); continue; }
    const pieces = piecesOf(x);
    if (caption && letters(textOf(x)).includes(caption)) {
      const { stream } = pieces.find(isText);
      const own = pieces.filter((p) => p.stream === stream);
      drop(captions.length ? pieces : pieces.filter((p) => p.stream !== stream));
      if (!captions.length) captions.push(own.length === pieces.length ? Object.assign(x, { role: 'Caption', caption: own[0].moment }) : block('Caption', [leaf(own)], { caption: own[0].moment }));
      continue;
    }
    if (CONTINUED.test(textOf(x)) && textOf(x).length < 60) { drop(pieces); continue; }
    const [first, ...rest] = pieces.filter(isText);
    if (first && marks.has(first.text) && rest.length && x.role === 'P' && x.kids[0].pieces) {
      x.kids[0] = leaf(x.kids[0].pieces.filter((p) => p !== first));
      const item = block('LI', [block('Lbl', [leaf([first])]), block('LBody', [x])]);
      if (notes.at(-1)?.role === 'L') notes.at(-1).kids.push(item); else notes.push(block('L', [item]));
      continue;
    }
    notes.push(x);
  }
  return { captions, notes };
}

/** The cells that `source` types with what was made for each (`elements`), and what was made beside them (`extra`); null when they do not fit. */
function fitTyped(contents, source, name) {
  const options = SPECIFICATION.exec(source)?.[0] || '';
  const text = source.slice(options.length);
  const grid = typedCells(text);
  if (grid.length < 2) return null;
  spanTyped(grid, options);
  // an environment of the author's own hides its options
  const isTold = /tblr|^(booktabs|(long|tall)tabs)$/.test(name);
  // titles of groups in the first row: the columns' own are below, beside what spans both rows
  const grouped = () => (grid[0].some((c) => !c.empty && c.columns > 1) ? Math.min(grid.length - 1, maxOf(grid[0].map((c) => c.rows))) : 1);
  const head = isTold ? typedHead(grid, options, text) : grouped();
  const hidden = new Set();
  grid.forEach((cells, i) => cells.forEach((c, j) => { for (let y = 0; y < c.rows; y++) for (let x = 0; x < c.columns; x++) if (x || y) hidden.add(`${i + y} ${j + x}`); }));
  grid.forEach((cells, i) => cells.forEach((c, j) => { c.hidden = hidden.has(`${i} ${j}`); }));
  const filled = grid.flat().filter((c) => !c.empty && !c.hidden);
  let free = contents.length - filled.length;
  if (free < 0 || !filled.length) return null;
  const wordsAt = (i) => (contents[i] ? letters(textOf(contents[i])) : '');
  // captions, notes and the heads of later pages are set among the cells
  const extra = [];
  let at = 0;
  for (const c of filled) {
    const words = letters(c.words);
    const isMade = /\\/.test(c.words);
    // x_{1}^{2} may be set as x, 2, 1
    const inOrder = (w) => [...w].sort().join('');
    const isIt = (i) => !words || (/[_^]/.test(c.words) && inOrder(wordsAt(i)) === inOrder(words)) || wordsAt(i).slice(0, 3) === words.slice(0, 3) || (isMade && wordsAt(i) && words.includes(wordsAt(i)));
    let skip = 0;
    while (skip <= free && !isIt(at + skip)) skip++;
    if (skip > free) { if (!isMade) return null; skip = 0; }
    append(extra, contents.slice(at, at + skip));
    at += skip;
    free -= skip;
    c.elements = [contents[at++]];
    // \makecell sets one cell in several pieces: they are the words that stand in it
    while (free > 0 && wordsAt(at) && words.includes(wordsAt(at - 1)) && words.includes(wordsAt(at))) { c.elements.push(contents[at++]); free--; }
  }
  append(extra, contents.slice(at));
  // rows may come out of a command
  return extra.length && filled.some((c) => /^\\[A-Za-z@]+$/.test(c.words) || (extra.length > filled.length && /^\\[A-Za-z@]+\s*\{/.test(c.words))) ? null : { grid, head, options, extra };
}

/** A table of tabularray, which sets its cells one by one: the source says how they lie, or their places on the page. Null when neither does. */
function typedTable(builder, node) {
  const contents = builder.blocks(builder.parts(node)).filter((x) => !x.item && (firstText(x) || x.role !== 'P'));
  const here = () => builder.source.between(node.event, builder.event(node.to) || node.event).split('\n').map(withoutComment).join('\n');
  // several in one argument begin at the same place
  const inArgument = () => {
    const alike = builder.record.events.filter((e) => e?.code === 'V' && e.text === node.event.text && e.place === node.event.place && e.file === node.event.file);
    return builder.source.environmentBefore(node.event, node.event.text, alike.length - 1 - alike.indexOf(node.event));
  };
  const typed = fitTyped(contents, here(), node.text) || fitTyped(contents, inArgument(), node.text);
  const own = SPECIFICATION.exec(here())?.[0] || '';
  const said = [/\bcaption\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(own)?.[1], ...[...own.matchAll(/\b(?:note|remark)\s*\{[^{}]*\}\s*=\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1])].map((w) => letters(plain(utf8(w || '')))).filter((w) => w.length > 3);
  const isSaid = (x) => said.some((w) => letters(textOf(x)).includes(w));
  const isOther = (x) => x.role === 'Caption' || CONTINUED.test(textOf(x)) || isSaid(x);
  const { grid, head, options, extra } = typed || { grid: laidOut(contents.filter((x) => !isOther(x))), head: 1, options: SPECIFICATION.exec(here())?.[0] || '', extra: contents.filter(isOther) };
  if (!grid) return null;
  const names = [];
  const rows = grid.map((cells, i) => block('TR', cells.flatMap((c, j) => {
    if (c.hidden || cells.slice(0, j).some((b, k) => k + b.columns > j)) return [];
    const own = c.empty ? [] : c.elements;
    const [x] = own;
    tellCrosses(own.length === 1 && x.role === 'P' ? x.kids : own);
    const cell = block(i < head ? 'TH' : 'TD', own.length === 1 && x.role === 'P' ? x.kids : own, { columns: c.columns, rows: c.rows, scope: i < head ? 'Column' : undefined });
    if (i >= head && !j && x) names.push(cell);
    return [cell];
  })));
  if (names.filter((x) => /\p{L}/u.test(textOf(x))).length > 0.6 * names.length) for (const x of names) Object.assign(x, { role: 'TH', scope: 'Row' });
  const { captions, notes } = besideCells(extra, options);
  const body = rows.slice(head);
  if (head) for (const i of headsAgain(rows.map((r) => r.kids.map((c) => textOf(c).trim())), head)) for (const c of rows[i].kids) Object.assign(c, { role: 'TH', scope: 'Column' });
  spreadNames(body);
  nameSeconds(body);
  nameBesideBlanks(body);
  evenNames(body);
  // In the hills over the rows of years below it
  const width = maxOf(grid.map((cells) => cells.length));
  const isOver = (r) => r.kids.length === 1 && r.kids[0].columns >= width;
  const over = body.filter((r, i) => isOver(r) && body[i + 1] && !isOver(body[i + 1]));
  if (over.length > 1 && over.length === body.filter(isOver).length && over.every((r) => /^\P{N}*\p{L}{2}/u.test(textOf(r)) && textOf(r).trim().length <= SENTENCE)) for (const { kids: [c] } of over) Object.assign(c, { role: 'TH', scope: c.scope || 'Row' });
  return [...captions, block('Table', rows, { head, event: node.event }), ...notes];
}

/** What the foot of a page says when the table goes on. */
const CONTINUED = /contin|next page|fortsetz|nächste|suite|página|pagina|продолж/i;

/**
 * Puts a table over several pages together again, in `kids` in place. It is
 * made in parts: caption and first head, the head of the other pages, the
 * feet, the body.
 */
function joinLongTable(kids) {
  const drop = (x) => { for (const p of piecesOf(x)) p.repeated = true; };
  for (const x of kids.filter((y) => y.role === 'Caption').slice(1)) { drop(x); kids.splice(kids.indexOf(x), 1); }
  const parts = kids.filter((x) => x.role === 'Table');
  const nameAll = (rows) => { spreadNames(rows); nameSeconds(rows); nameBesideBlanks(rows); evenNames(rows); };
  if (parts.length < 2) { for (const t of parts) if (!t.namesNone) nameAll(t.kids.slice(t.head)); return; }
  const width = (r) => r.kids.reduce((n, c) => n + (c.columns || 1), 0);
  const columns = maxOf(parts.flatMap((t) => t.kids.map(width)));
  // the head of the other pages: the rows of the first one again, below "Table 1 (continued)"
  const names = new Set(parts[0].kids.map((r) => letters(textOf(r))));
  const isAgain = (r) => names.has(letters(textOf(r))) || (r.kids.length === 1 && r.kids[0].columns >= columns);
  const longer = parts.findIndex((t, i) => i && t.kids.length > 2 && !t.kids.every(isAgain));
  const body = longer < 0 ? parts.length - 1 : longer;
  const rows = [];
  const seen = new Set();
  let head = 0;
  const end = parts[parts.length - 1].kids.flatMap(piecesOf).filter((p) => isText(p) && p.stream?.page).at(-1);
  // the foot of the last page may hold the notes of the table
  const isLastFoot = (r) => !!end && !CONTINUED.test(textOf(r)) && piecesOf(r).flatMap((p) => [p, ...(p.again || [])]).some((p) => p.kind === 'G' && p.stream === end.stream && p.y < end.y - 0.3 * end.size);
  const notes = [];
  parts.forEach((part, i) => {
    for (const r of part.kids) {
      const text = letters(textOf(r));
      const wholeWidth = r.kids.length === 1 && r.kids[0].columns >= columns; // "continued on the next page"
      if (i && i < body && wholeWidth && !seen.has(text) && isLastFoot(r)) {
        seen.add(text);
        const { kids: inside } = r.kids[0];
        append(notes, inside.every((x) => x.pieces || !x.block) ? [block('P', inside)] : inside);
        continue;
      }
      if (i < body && (seen.has(text) || (i && (wholeWidth || rows.length)))) { drop(r); continue; }
      seen.add(text);
      if (i < body) {
        head++;
        for (const c of r.kids) if (c.kids.length) Object.assign(c, { role: 'TH', scope: 'Column' });
      } else {
        // no head of its own: its first cell is what the ones below are
        const named = part.kids.some((x) => x.kids[0]?.scope === 'Row');
        for (const c of r.kids) if (c.scope === 'Column') Object.assign(c, named && c === r.kids[0] && c.kids.length ? { scope: 'Row' } : { role: 'TD', scope: undefined });
      }
      rows.push(r);
    }
  });
  const [first] = parts;
  const answer = parts.find((t) => t.answer)?.answer;
  // what the author says may stand behind the head of the other pages
  Object.assign(first, { kids: rows, head, ...(answer && { answer, said: true }) });
  if (!parts.some((t) => t.namesNone)) nameAll(rows.slice(head));
  for (const t of parts.slice(1)) kids.splice(kids.indexOf(t), 1);
  replace(kids, kids.indexOf(first) + 1, 0, notes);
}

/** The deluxetable of AASTeX sets its title as a first row, and a caption, "Table 5 (continued)", on the pages behind it alone: the title is the caption, and the other says nothing new. */
function takeTitle(kids) {
  const table = kids.find((x) => x.role === 'Table');
  const caption = kids.find((x) => x.role === 'Caption');
  const [title] = table?.kids || [];
  const cell = title?.kids.length === 1 ? title.kids[0] : null;
  if (!caption || !cell || !title.kids[0].scope || !CONTINUED.test(textOf(caption)) || CONTINUED.test(textOf(title))) return;
  const label = letters(textOf(caption).split(/[(\[]/)[0]);
  if (!label || !/\d/.test(label) || !letters(textOf(title)).startsWith(label)) return;
  for (const p of piecesOf(caption)) p.repeated = true;
  caption.kids = cell.kids.flatMap((k) => (k.role === 'P' ? k.kids : [k]));
  table.kids.shift();
  if (table.head) table.head--;
  kids.splice(kids.indexOf(caption), 1);
  kids.splice(kids.indexOf(table), 0, caption);
}

/**
 * The same for supertabular and xtab, which begin a new alignment on each page:
 * head, rows, tail. The heads of later pages and the tails of earlier ones say
 * nothing new.
 */
function joinPages(kids) {
  const parts = kids.filter((x) => x.role === 'Table');
  if (parts.length < 2) return;
  const width = (r) => r.kids.reduce((n, c) => n + (c.columns || 1), 0);
  const columns = maxOf(parts.flatMap((t) => t.kids.map(width)));
  const isWhole = (r) => r.kids.length === 1 && r.kids[0].columns >= columns;
  const text = (r) => letters(textOf(r));
  const drop = (r) => { for (const p of piecesOf(r)) p.repeated = true; };
  const [first] = parts;
  const head = new Set(first.kids.filter((r) => r.kids.some((c) => c.scope === 'Column')).map(text));
  const answer = parts.find((t) => t.answer)?.answer;
  const isSame = (r, n) => !!r && !!first.kids[n] && !!textOf(r).trim() && textOf(r) === textOf(first.kids[n]);
  const rows = [];
  parts.forEach((t, i) => {
    let own = [...t.kids];
    // what the author calls no head comes again on each page all the same
    if (i && answer) {
      const before = own.length && isWhole(own[0]) && isSame(own[1], 0) ? 1 : 0;
      let again = 0;
      while (isSame(own[before + again], again)) again++;
      if (again) for (const r of own.splice(0, before + again)) drop(r);
    }
    if (i) while (own.length && (head.has(text(own[0])) || (isWhole(own[0]) && own[0].kids[0].role === 'TH') || (isWhole(own[0]) && own[1] && head.has(text(own[1]))))) drop(own.shift());
    if (i < parts.length - 1) while (own.length && isWhole(own.at(-1))) drop(own.pop());
    if (i) for (const r of own) for (const c of r.kids) if (c.scope === 'Column') Object.assign(c, { role: 'TD', scope: undefined });
    append(rows, own);
  });
  // the names of the first page's rows are names on the next one too
  const named = first.kids.filter((r) => r.kids.length > 1 && r.kids[0].scope !== 'Column');
  if (named.filter((r) => r.kids[0].scope === 'Row').length > 0.5 * named.length) {
    for (const r of rows) if (r.kids.length > 1 && r.kids[0].role === 'TD' && firstText(r.kids[0])) Object.assign(r.kids[0], { role: 'TH', scope: 'Row' });
  }
  first.kids = rows;
  if (answer) Object.assign(first, { answer, said: true });
  for (const t of parts.slice(1)) kids.splice(kids.indexOf(t), 1);
}

module.exports = { isBoldPiece, isTabularray, typedCells, typedTable, table, isLong, joinLongTable, takeTitle, joinPages };
