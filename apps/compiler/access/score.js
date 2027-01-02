'use strict';
/**
 * Which columns of a table name its rows, decided by all that speaks for and against it at once, and how sure that is.
 *
 * Each rule in tables.js was made for the few tables someone had read; together they were wrong in one of five tables that nobody had.
 * Here each observation has a weight, and the sum decides. The weights come from 490 tables of 189 papers, each read by two who
 * did not know what the writer tells; what was wrong in fewer than five of them has none. What the rules found is one observation
 * of them. To mend it, add an observation that holds for many tables and weigh all anew, and never a weight alone.
 */
const { headsOf, isBlank, isHead, isMark, isNumber, isWord, filled, matrixOf } = require('./grid.js');
const { maxOf } = require('./lists.js');

/** Ten make the odds 2.7 times as good. */
const BASE = 2;
const WEIGHTS = {
  // the rules found it
  told: 27,
  // one name in the head stands over it and the first column
  underFirstSpan: 22,
  // the first column
  first: 13,
  // its head is blank
  nameless: 13,
  // nearly all behind it is of numbers
  numbersBehind: 8,
  // a name over several rows stands before it
  behindMerged: 8,
  // 2 | 3 | 4 | 5, and the same or the like again below the next name
  risesInGroups: 6,
  // words behind a running number: 1 | Oak
  behindCount: 6,
  // rows that are alike in the columns before it differ here
  tellsTwins: 3,
  // the first column where all others hold the same kind: a grid of results
  alikeAll: -3,
  // all columns before it are of words
  behindWords: -7,
  // one row or two
  fewRows: -9,
  // a fifth of it is blank
  hasBlanks: -12,
  // 1.5 | 0.72: results
  decimals: -15,
  // the table has no head
  noHead: -17,
  // numbers behind another column, neither rising nor falling
  plainNumbers: -18,
  // nothing stands behind it
  last: -21,
  // the columns before it tell all rows apart already: what it says is what they have
  tellsNothing: -31,
};

/** The points of a column that holdsResults(), which no other observation outweighs: of 490 tables read, none of those columns named its rows. */
const RESULTS = -40;
/** The points of a further column of names for which enough speaks, but which looks like what is said of the first, see saysOfFirst(): no name, and the author is asked. */
const DOUBTED = -5;
/** 61 % | 61 ± 3 | 400 × 210 | Score: 14.2 */
const MEASURED = /\d\s*(?:\\?%|[±×]\s*\d)|^\p{L}[^\d]*:\s*[\u2212-]?\d[\d.,]*\S?$/u;
/** As many answers as a question may have. */
const MOST_READINGS = 4;
/** Columns further right are no names, unless the rules say so or the table begins again there. */
const MOST_NAMES = 5;
/** Characters: longer than a name. */
const LONG = 60;

const share = (list, is) => (list.length ? list.filter(is).length / list.length : 0);
const isLong = (w) => w.length > LONG || (/[\p{L}\p{N}][.!?]$/u.test(w) && w.split(/\s+/).length > 3);
const isDecimal = (w) => isNumber(w) && /\d[.,]\d/.test(w);
/** What a cell holds: nothing, a decimal, a whole number, a mark, a sentence or a word. */
const kindOf = (w) => (isBlank(w) ? '' : isDecimal(w) ? 'decimal' : isNumber(w) ? 'number' : isMark(w) ? 'mark' : isLong(w) ? 'sentence' : 'word');
/** The form of what was measured: 61 % and 7 % have the same, 50 % and 76.1 % have not. */
const formOf = (w) => w.replace(/[\u2212-]/g, '').replace(/\d+(?:,\d{3})*([.,]\d+)?/g, (_, part) => (part ? '9.9' : '9')).replace(/\s+/g, '');
const isDots = (w) => /^[\s⋯…·.⋮⋱]+$/.test(w);
/** Of 61 ± 3 the 61. */
const valueOf = (w) => parseFloat(w.replace(/\u2212/g, '-').replace(/,(?=\d{3})/g, '').replace(/(\d\D*?)[±∓×].*/, '$1').replace(/[^\d.-]/g, ''));
const rises = (list) => list.length > 1 && [1, -1].some((sign) => list.every((v, i) => !i || sign * (v - list[i - 1]) > 0));

/** The columns of a table with what is told of them, `isTold`, and their points, above 0 for names: [{ column, isTold, points, because }]. */
function scoreColumns(table) {
  const grid = matrixOf(table);
  const width = Math.max(0, maxOf(grid.map((r) => r.length)));
  for (const r of grid) while (r.length < width) r.push(null);
  const columns = Array.from({ length: width }, (_, k) => k);
  const rows = grid.filter((r) => filled(r).length > 1);
  const body = rows.filter((r) => !isHead(r));
  const heads = headsOf(rows);
  const wordsIn = columns.map((k) => body.map((r) => r[k]?.words || ''));
  const shown = wordsIn.map((list) => list.filter((w) => !isBlank(w)));
  const isOfNumbers = columns.map((k) => share(shown[k], isNumber) > 0.6);
  const isOfWords = columns.map((k) => shown[k].length > 0.3 * body.length && share(shown[k], isWord) > 0.6);
  const mergedIn = columns.map((k) => body.filter((r) => r[k]?.cell.rows > 1).map((r) => r[k].cell));
  // one row of many that is broken over two makes no groups of rows
  const isMerged = mergedIn.map((cells) => new Set(cells).size > 1 || cells.length > 0.15 * body.length);
  const isTold = columns.map((k) => { const own = body.map((r) => r[k]).filter((c) => c?.isFirst && !isBlank(c.words)); return share(own, (c) => c.cell.role === 'TH' && c.cell.scope === 'Row') > 0.5; });
  const nameOf = (k) => heads.map((r) => r[k]).filter((c, i, all) => c?.words && (c.cell.columns || 1) === 1 && all.findIndex((d) => d?.cell === c.cell) === i).map((c) => c.words).join(' ');
  const names = columns.map(nameOf);

  /** The part of the rows that have a twin, another with the same words in `some` columns. */
  const twins = (some) => {
    const keys = body.map((r, i) => some.map((k) => (r[k]?.cell.rows > 1 && !isMerged[k] ? `${i} ` : '') + wordsIn[k][i]).join('\n'));
    const times = new Map();
    for (const key of keys) times.set(key, (times.get(key) || 0) + 1);
    return share(keys, (key) => times.get(key) > 1);
  };
  const numbersAt = (k) => wordsIn[k].map((w) => (/^\(?\d+[.)]?$/.test(w) ? parseInt(w.replace('(', ''), 10) : NaN));
  const firsts = width ? numbersAt(0) : [];
  // a running number tells all rows apart and says nothing of them
  const isCount = firsts.length > 2 && firsts[0] <= 1 && firsts.every((n, i) => n === firsts[0] + i);
  const isSeries = (k) => wordsIn[k].length > 2 && rises(numbersAt(k));

  /** 2 | 3 | 4 | 5 beside Rounds and again beside Loss: the numbers rise below each name, in one group of three rows at least. */
  const risesBelowNames = (k) => {
    const values = wordsIn[k].map((w) => (isNumber(w) ? valueOf(w) * (/k$/i.test(w) ? 1e3 : /M$/.test(w) ? 1e6 : 1) : NaN));
    if (values.length < 4 || values.some(Number.isNaN)) return false;
    const groups = [];
    values.forEach((v, i) => { if (!i || columns.slice(0, k).some((n) => wordsIn[n][i] && wordsIn[n][i] !== wordsIn[n][i - 1])) groups.push([]); groups.at(-1).push(v); });
    const long = groups.filter((g) => g.length > 1);
    return long.some((g) => g.length > 2) && long.every(rises) && long.flat().length >= 0.7 * values.length;
  };

  // the same names again behind the middle: what holds for the first column holds for that one
  const half = [width / 2, width / 3].find((w) => Number.isInteger(w) && w > 1 && names[0] && names.slice(0, w).some((n) => /\p{L}/u.test(n))
    && columns.slice(w).filter((k) => names[k] === names[k % w]).length >= 0.7 * (width - w));
  // the list beside may be the shorter one
  const beginsAgain = (k) => !!half && k > 0 && k % half === 0 && names[k].slice(0, 4) === names[0].slice(0, 4) && share(wordsIn[k].map((w, i) => [kindOf(w), kindOf(wordsIn[0][i])]).filter(([own]) => own), ([own, other]) => own === other) > 0.7;

  const isMeasuredAs = (k, n) => share(body.map((_, i) => i).filter((i) => !isBlank(wordsIn[k][i])), (i) => MEASURED.test(wordsIn[k][i]) && formOf(wordsIn[k][i]) === formOf(wordsIn[n]?.[i] || '')) > 0.5;
  /** Results: measured as the column beside it is, below numbers as that is, or nothing but dots. A share that rises may be a setting. */
  const holdsResults = (k, isSetting) => (shown[k].length > 0 && shown[k].every(isDots))
    || (k ? !isSetting && (isMeasuredAs(k, k + 1) || isMeasuredAs(k, k - 1)) : width > 2 && columns.slice(1).every((n) => isMeasuredAs(0, n)))
    || (k > 0 && k + 1 < width && isNumber(names[k]) && isNumber(names[k + 1]));

  /** What is said of the thing in the first column, and no second name: numbers that fall behind 1 | 2 | 3, or values of which one has its error. */
  const saysOfFirst = (k, values) => k > 0 && ((isCount && values.length > 2 && values.length === shown[k].length && values.every((v, i) => !i || v < values[i - 1])) || shown[k].some((w) => /\d\s*±/.test(w)));

  const scored = columns.filter((k) => k < MOST_NAMES || isTold[k] || beginsAgain(k)).map((k) => {
    const own = shown[k];
    const behind = columns.slice(k + 1);
    const left = columns.slice(0, k).filter((n) => n || !isCount);
    const before = left.length ? twins(left) : 1;
    const after = twins([...left, k]);
    const values = own.map((w) => w.replace(/^(\d+)\s*[–-]\s*\d+$/, '$1')).filter(isNumber).map(valueOf);
    // three results may rise by chance
    const isRising = values.length === own.length && own.length > (k ? 3 : 2) && rises(values);
    const observed = {
      told: isTold[k],
      first: k === 0,
      last: !behind.length,
      decimals: share(own, isDecimal) > 0.5,
      plainNumbers: k > 0 && isOfNumbers[k] && !isRising && !risesBelowNames(k),
      risesInGroups: k > 0 && isOfNumbers[k] && risesBelowNames(k),
      behindMerged: k > 0 && isMerged[k - 1],
      behindCount: k === 1 && isSeries(0) && isOfWords[1] && new Set(own).size > 0.7 * own.length,
      behindWords: k > 0 && left.every((n) => isOfWords[n]),
      numbersBehind: behind.length > 0 && share(behind, (n) => isOfNumbers[n]) > 0.6,
      tellsNothing: k > 0 && before < 0.1,
      tellsTwins: k > 0 && before > 0.3 && after < 0.5 * before,
      hasBlanks: !isMerged[k] && share(wordsIn[k], isBlank) > 0.2,
      underFirstSpan: k > 0 && heads.some((r) => r[0]?.words && r[0].cell.columns > 1 && r[0].cell.columns < width && r[k]?.cell === r[0].cell),
      alikeAll: k === 0 && width > 2 && !isOfWords[0] && behind.every((n) => share(wordsIn[n].map((w, i) => kindOf(w) === kindOf(wordsIn[0][i])), Boolean) > 0.8),
      nameless: !(heads.at(-1)?.[k]?.words) && heads.length > 0,
      noHead: !heads.length,
      fewRows: body.length < 3,
    };
    const because = Object.keys(WEIGHTS).filter((name) => observed[name]);
    if (holdsResults(k, observed.risesInGroups || (isRising && isOfNumbers[k]))) return { column: k, isTold: isTold[k], points: RESULTS, because: ['results'] };
    const points = because.reduce((sum, name) => sum + WEIGHTS[name], BASE);
    return { column: k, isTold: isTold[k], points: points > 0 && saysOfFirst(k, values) ? DOUBTED : points, because };
  });
  for (const c of scored) if (beginsAgain(c.column)) Object.assign(c, { points: scored[0].points, isAgain: true });
  return { scored, body };
}

/**
 * The readings of a table by the chance that each is right: [{ named, chance }], the numbers of the columns that name the rows, the
 * likeliest first and MOST_READINGS at most. The columns are taken as if each were decided by itself.
 */
function readingsOf(scored) {
  const own = scored.filter((c) => !c.isAgain).sort((a, b) => Math.abs(a.points) - Math.abs(b.points));
  const sure = own.reduce((all, c) => all / (1 + Math.exp(-Math.abs(c.points) / 10)), 1);
  const near = own.slice(0, MOST_NAMES);
  const all = [];
  for (let n = 0; n < 2 ** near.length; n++) {
    const turned = new Set(near.filter((_, i) => (n >> i) & 1).map((c) => c.column));
    const isName = (c) => (c.points > 0) !== turned.has(c.isAgain ? 0 : c.column);
    all.push({ named: scored.filter(isName).map((c) => c.column + 1), chance: near.reduce((chance, c) => (turned.has(c.column) ? chance * Math.exp(-Math.abs(c.points) / 10) : chance), sure) });
  }
  return all.sort((a, b) => b.chance - a.chance).slice(0, MOST_READINGS);
}

/** Gives the cells of each column of names the role of a head, and takes it from the others; `table.readings` are then those of readingsOf(). */
function settleNames(table) {
  if (table.areNamesSettled) { table.readings = []; return; }
  const { scored, body } = scoreColumns(table);
  const names = new Set(scored.filter((c) => c.points > 0).map((c) => c.column));
  for (const { column, isTold, points } of scored) {
    if (isTold === points > 0) continue;
    for (const row of body) {
      const c = row[column];
      if (!c?.isFirst || isBlank(c.words) || (column && row[column - 1]?.cell === c.cell)) continue;
      // what stands for a name and a value, not measured, is none
      const isWide = Array.from({ length: c.cell.columns || 1 }, (_, n) => column + n).some((n) => !names.has(n));
      if (points > 0 && !isWide) Object.assign(c.cell, { role: 'TH', scope: 'Row' });
      if (points <= 0 && c.cell.role === 'TH') Object.assign(c.cell, { role: 'TD', scope: undefined });
    }
  }
  table.readings = readingsOf(scored);
}

module.exports = { readingsOf, scoreColumns, settleNames };
