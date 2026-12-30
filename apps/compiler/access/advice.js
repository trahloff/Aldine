/**
 * What an author can say better: advice beside the faults, for things that no
 * tag can mend. So far one: a table in which bold, a line below or a colour
 * means something. A screen reader reads the bare numbers.
 */
const { each, element, leaf, textOf, piecesOf, isText, wordsOf } = require('./elements.js');
const { isBoldPiece } = require('./tables.js');

const COLOURS = 'green|red|blue|yellow|orange|purple|violet|pink|teal|cyan|magenta|brown|gr[ae]y|grün|rot|blau|gelb|lila|violett|rosa|türkis|braun|grau';
const THINGS = 'cells?|entries|numbers?|values?|figures?|text|rows?|columns?|backgrounds?|shading|colou?r|font|type|Zellen?|Werte?|Zahlen?|Einträge|Zeilen?|Spalten?|Hintergrund|Schrift';
const MEANS = '=|:|is|are|indicates?|denotes?|marks?|means?|shows?|represents?|highlights?|refers?|stands? for|corresponds?|ist|sind|bedeute[nt]|kennzeichne[nt]|markier(?:t|en)|zeig(?:t|en)|steh(?:t|en) für';
/** The same words at the beginning of a sentence too; "in Red River" is no colour. */
const anyCase = (words) => words.split('|').map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
/** The marks an author may name, each with its words in a caption and what the note calls it. */
const MARKS = [
  ['bold', /\bbold(?:face|faced|ed)?\b|\bfett(?:e[nrms]?|gedruckt\p{L}*|druck|schrift)?\b/iu],
  ['italics', /\bitalic(?:s|i[sz]ed)?\b|\bkursiv\p{L}*/iu],
  ['a line below', /\bunderlin(?:e|es|ed|ing)\b|\bunterstr(?:ichen\p{L}*|eichung)/iu],
  ['a colour', new RegExp(`\\b(?:[Ii]n|[Ww]ith|[Bb]y|[Mm]it) (?:light |dark |hell|dunkel)?(?:${COLOURS})\\b(?!\\s+(?:box|frame|line|arrow|curve|circle))|\\((?:${COLOURS})\\)|(?<![\\p{L}-])(?:[Ll]ight |[Dd]ark |[Hh]ell|[Dd]unkel)?(?:${anyCase(COLOURS)})(?: hinterlegt\\p{L}*)?(?:[- ](?:${THINGS}))?\\s*(?:${MEANS})(?!\\p{L})|\\b(?:[Ss]haded|[Cc]olou?red|[Ff]arbig\\p{L}*|[Ss]chattiert\\p{L}*|grau hinterlegt\\p{L}*)\\b`, 'u')],
];
/** Without one of these a sentence only names the look of something. */
const MEANING = /\bin (?:bold|italics|kursiv|fett)|\b(?:best|better|worse|worst|second|top|high(?:est|er)|low(?:est|er)|larg(?:est|er)|small(?:est|er)|winn(?:er|ing)|runner-up|significan\p{L}*|improve\p{L}*|indicat\p{L}*|denot\p{L}*|mark(?:s|ed)?|highlight\p{L}*|represent\p{L}*|means?|ours?|bester?|beste[ns]?|zweit\p{L}*|höchst\p{L}*|niedrigst\p{L}*|besser\p{L}*|schlechter\p{L}*|signifikan\p{L}*|kennzeichne\p{L}*|markier\p{L}*|hervorgehoben\p{L}*|bedeute[nt])\b/iu;
/** "Bold entries pass the test": what is said of the numbers in a look is the meaning of the look. */
const OF_NUMBERS = new RegExp(`\\b(?:bold(?:face|faced|ed)?|italic(?:i[sz]ed)?|underlined|shaded|colou?red|${COLOURS})\\s+(?:cells?|entries|numbers?|values?|figures?|rows?|columns?|results?|scores?)\\b`, 'iu');
const BEST = /\b(?:best|top|winn(?:er|ing)|beste[nrs]?)\b/iu;
const BETTER = /\b(?:better|preferred|besser(?:e[nrs]?)?|bevorzugte?[nrs]?)\b/iu;

/** The marks that sentences of a caption give a meaning to. */
function marksIn(text) {
  const found = [];
  let [best, better] = [false, false];
  for (const sentence of text.split(/(?<=[.;!?])\s+(?=\p{Lu}|\p{L}{4})/u)) {
    if (!MEANING.test(sentence) && !OF_NUMBERS.test(sentence)) continue;
    const here = MARKS.filter(([, words]) => words.test(sentence)).map(([name]) => name);
    if (here.length && BEST.test(sentence)) best = true;
    else if (here.length && BETTER.test(sentence)) better = true;
    for (const name of here) if (!found.includes(name)) found.push(name);
  }
  return { found, what: best ? 'the best values' : better ? 'the better values' : 'something' };
}

/** Whether some of the text of a table is bold and some is not: a caption may speak of another table. */
function isPartlyBold(table, fonts) {
  const bold = new Set(piecesOf(table).filter((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text || '')).map((p) => isBoldPiece(p, fonts)));
  return bold.size > 1;
}

const tablesPartlyBold = (doc, fonts) => { let is = false; each(doc, (x) => { if (x.role === 'Table' && !is) is = !x.tells?.has('bold') && isPartlyBold(x, fonts); }); return is; };
const listed = (marks) => (marks.length > 1 ? `${marks.slice(0, -1).join(', ')} and ${marks.at(-1)} mark` : `${marks[0]} marks`);

/** What the text says of its own frames: "every guest who stays appears in framed text", "the winners are boxed". */
const FRAMES = /\b(?:framed|boxed)\s+(?:text|names?|entries|cells?|numbers?|values?|letters?)\b|\b(?:is|are|appears?|shown|marked|set|highlighted)\s+(?:\p{L}+\s+)?(?:framed|boxed|(?:in|by|with|using)\s+(?:a\s+)?(?:box(?:es)?|frames?))(?!\p{L})/iu;

/** The words around a table that may give its look a meaning: its captions, else the notes below. */
function wordsAround(x) {
  const [captions, below] = [/^Caption$/, /^(P|L|Note)$/].map((is) => x.kids.filter((y) => is.test(y.role)).map(textOf).join(' ').replace(/\s+/g, ' '));
  return [[captions, 'caption'], [below, 'note']];
}

/** The number of a table, by its caption. */
const NUMBER = /^\s*(?:Table|Tab\.|Tabelle)\s*((?:[A-Z]\.?)?\d+(?:\.\d+)*|[IVXL]+)(?![\p{L}\d])/iu;
/** The numbers of the tables that a sentence names: "Tables 1, 2 and 4", "Tables 3 to 5". */
function namedIn(sentence) {
  const out = new Set();
  for (const [all] of sentence.matchAll(/\b(?:Tables?|Tabs?\.|Tabellen?)\s*(?:[A-Z]\.?)?[\dIVXL][\dIVXL.]*(?:(?:,\s*(?:and\s+|und\s+)?|\s+(?:and|und|to|bis)\s+|\s*[–-]\s*)(?:(?:Tables?|Tabelle)\s*)?(?:[A-Z]\.?)?\d[\d.]*)*/gu)) {
    for (const [n] of all.matchAll(/(?<=[\s–-])(?:[A-Z]\.?)?(?:\d+(?:\.\d+)*|[IVXL]+)(?!\p{L})/gu)) out.add(n);
    const [, from, to] = /(\d+)\s*(?:to|bis|–|-)\s*(\d+)$/.exec(all.trim().replace(/\.$/, '')) || [];
    for (let n = +from; n < +to && +to - +from < 20; n++) out.add(String(n));
  }
  return out;
}
/** The sentences of the running text that give looks a meaning and name tables: [{ x, sentence, found, what, tables }]. */
function saidInText(doc) {
  const byNumber = new Map();
  each(doc, (x) => {
    if (!x.float || !x.kids) return;
    const number = NUMBER.exec(wordsAround(x)[0][0])?.[1];
    const tables = x.kids.filter((y) => y.role === 'Table');
    if (number && tables.length) byNumber.set(number, [...(byNumber.get(number) || []), ...tables]);
  });
  const out = [];
  const visit = (list) => {
    for (const x of list) {
      if (x.float || x.role === 'Note' || !x.kids) continue;
      if (x.role !== 'P') { visit(x.kids); continue; }
      for (const sentence of textOf(x).replace(/\s+/g, ' ').split(/(?<=[.;!?])\s+(?=\p{Lu})/u)) {
        if (!/\bTab/.test(sentence)) continue;
        const { found, what } = marksIn(sentence);
        if (found.length) out.push({ x, sentence, found, what, tables: [...namedIn(sentence)].flatMap((n) => byNumber.get(n) || []) });
      }
    }
  };
  if (byNumber.size) visit(doc);
  return out;
}

/** Whether a line is drawn right below all of some characters, as \\underline and \\uline set it; `rules`: the lines of each page. No line of the table, which is wider. */
function isUnderlined(pieces, rules) {
  const text = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
  if (!text.length || new Set(text.map((p) => p.stream)).size > 1) return false;
  const [x0, x1, y, size] = [Math.min(...text.map((p) => p.px)), Math.max(...text.map((p) => p.px2)), Math.min(...text.map((p) => p.py)), text[0].size];
  const below = (rules.get(text[0].stream) || []).filter(({ box }) => box[3] < y + 0.02 * size && box[1] > y - 0.45 * size && box[3] - box[1] < 0.12 * size && box[0] > x0 - 0.3 * size && box[2] < x1 + 0.3 * size);
  // \\uline draws a piece of the line below each character
  let reached = x0;
  for (const { box } of below.sort((p, q) => p.box[0] - q.box[0])) if (box[0] < reached + 0.15 * size) reached = Math.max(reached, box[2]);
  return below.length > 0 && reached > x1 - 0.15 * size;
}

const isFigure = (p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text || '');
const hasNumber = (pieces) => pieces.some((p) => isText(p) && /\p{N}/u.test(p.text || ''));
/** A leaf cut where its letters change to bold and back: **12** (34). Signs between belong to what stands before them, a bracket to what it opens. */
function partsByWeight(k, isBold) {
  const parts = [];
  for (const [i, p] of k.pieces.entries()) {
    const next = isFigure(p) ? p : /^[([{]$/.test(p.text || '') ? k.pieces.slice(i).find(isFigure) : null;
    if (!parts.length || (next && parts.at(-1).weight !== undefined && isBold(next) !== parts.at(-1).weight)) parts.push({ pieces: [] });
    parts.at(-1).pieces.push(p);
    if (next) parts.at(-1).weight ??= isBold(next);
  }
  return parts.length > 1 && parts.every((x) => x.weight === undefined || hasNumber(x.pieces)) ? parts.map((x) => leaf(x.pieces)) : [k];
}

/**
 * Bold and underlined numbers in a table whose caption, a note below it, or
 * the text says what that means: a listener hears which they are, "bold 0.21". Not
 * where all numbers of the table look so. A row that is bold from end to end
 * says so once, at its first words, and 1.0 ± 0.2 is one number.
 */
function tellNumbersByLook(doc, fonts, pieces) {
  const rules = Map.groupBy(pieces.filter((p) => p.kind === 'R' && p.box), (p) => p.stream);
  const isBold = (p) => isBoldPiece(p, fonts);
  const isBoldAll = (x) => piecesOf(x).filter(isFigure).every(isBold);
  const holders = (cell) => [cell, ...cell.kids.filter((k) => k.role === 'P')];
  const inText = saidInText(doc);
  each(doc, (x) => {
    if (!x.float || !x.kids) return;
    const around = wordsAround(x).flatMap(([words]) => marksIn(words).found);
    for (const table of x.kids.filter((y) => y.role === 'Table')) {
      const marks = [...around, ...inText.filter((y) => y.tables.includes(table)).flatMap((y) => y.found)];
      const looks = [
        marks.includes('bold') && ['bold', isBoldAll],
        marks.includes('a line below') && ['underlined', (k) => isUnderlined(k.pieces, rules)],
      ].filter(Boolean);
      if (!looks.length) continue;
      const numbers = [];
      const rows = [];
      each([table], (row) => {
        if (row.role !== 'TR') return;
        const own = { cells: row.kids.filter((c) => /^T[DH]$/.test(c.role)), numbers: [] };
        rows.push(own);
        for (const cell of own.cells) if (cell.role === 'TD') for (const x of holders(cell)) {
          if (looks[0][0] === 'bold') x.kids = x.kids.flatMap((k) => (k.pieces && hasNumber(k.pieces) ? partsByWeight(k, isBold) : [k]));
          x.kids.forEach((k, i) => { if (k.pieces && hasNumber(k.pieces)) own.numbers.push({ kids: x.kids, i, k, cell, said: [] }); });
        }
        numbers.push(...own.numbers);
      });
      for (const [word, is] of looks) {
        const found = numbers.filter(({ k }) => is(k));
        const isNone = word === 'bold' && !rows.some(({ cells }) => cells.some((c) => c.role === 'TD' && hasNumber(piecesOf(c)) && isBoldAll(c)));
        if ((!found.length && isNone) || (found.length === numbers.length && numbers.length)) continue;
        for (const n of found) n.said.push(word);
        (table.tells ||= new Set()).add(word);
      }
      if (table.tells?.has('bold')) for (const { cells, numbers: own } of rows) {
        const filled = cells.filter((c) => c.role === 'TD' && hasNumber(piecesOf(c)));
        if (filled.length < 3 || !filled.every(isBoldAll)) continue;
        const start = cells.filter((c) => c.kids).flatMap(holders).find((h) => h.kids.find((k) => k.pieces?.some(isFigure)));
        if (!start) continue;
        for (const n of own) n.said = n.said.filter((word) => word !== 'bold');
        for (const c of cells) each([c], (y) => { if (y.role === 'Formula') y.isInBoldRow = true; });
        const at = start.kids.findIndex((k) => k.pieces?.some(isFigure));
        const [k] = [start.kids[at]];
        // the cell may be a number itself
        const same = own.find((n) => n.k === k);
        if (same) same.said.unshift('all bold:');
        else start.kids[at] = element('Span', [k], { alt: `all bold: ${wordsOf(k.pieces).trim()}`, isNumberInLook: true, isBold: true });
      }
      let last = null;
      for (const n of numbers) {
        const between = last?.kids === n.kids ? wordsOf(n.kids.slice(last.i + 1, n.i).flatMap(piecesOf)) + /^\W*/u.exec(wordsOf(n.k.pieces).trim())[0] : '';
        const goesOn = last?.said.length > 0 && last.said.join() === n.said.join() && /^\s*[±∓(]/u.test(between);
        last = { ...n, said: [...n.said] };
        if (goesOn) n.said = [];
      }
      for (const { kids, i, k, said } of numbers) if (said.length) kids[i] = element('Span', [k], { alt: `${said.join(' ')} ${wordsOf(k.pieces).trim()}`, isNumberInLook: true, isBold: /bold/.test(said[0]) });
    }
  });
}

/** Notes for the author: [{ kind, text, element }]. `hasColours`: the paper loads a package for them. */
function advice(doc, fonts, hasColours) {
  const notes = [];
  const framed = [];
  each(doc, (x) => { if (x.role === 'Table' && x.hasFrames) framed.push(x); });
  if (framed.length && doc.some((x) => FRAMES.test(textOf(x)))) {
    const event = piecesOf(framed[0]).find((p) => p.file);
    notes.push({ kind: 'advice', event, text: `The text gives a meaning to frames, and ${framed.length === 1 ? 'a table has' : `${framed.length} tables have`} words in them. A listener does not hear a frame: say it in the text, or mark the words with a sign` });
  }
  each(doc, (x) => {
    if (!x.float || !x.kids) return;
    const tables = x.kids.filter((y) => y.role === 'Table');
    if (!tables.length) return;
    for (const [words, where] of wordsAround(x)) {
      const { found, what } = marksIn(words);
      const marks = found.filter((name) => (name === 'bold' ? tables.some((t) => !t.tells?.has('bold') && isPartlyBold(t, fonts)) : name === 'a line below' ? !tables.some((t) => t.tells?.has('underlined')) : name !== 'a colour' || hasColours));
      if (!marks.length) continue;
      const name = /^\s*((?:Table|Tab\.|Tabelle)\s*[\p{L}\d]+(?:[.\d]*\d)?)/iu.exec(wordsAround(x)[0][0])?.[1].replace(/\s+/g, ' ');
      notes.push({ kind: 'advice', element: x, event: piecesOf(x).find((p) => p.file), text: `${where === 'caption' ? 'The caption of' : 'A note below'} ${name || 'this table'} says that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
      return;
    }
  });
  // "the best is underlined in Tables 1 and 3", said in the running text
  const noted = notes.map((n) => n.text).join(' ');
  const partly = tablesPartlyBold(doc, fonts);
  for (const { x, sentence, found, what, tables } of saidInText(doc)) {
    const [named, number] = /\b(?:Tables?|Tabs?\.|Tabellen?)\s*(\d+)(?:(?:,\s*(?:and\s+)?|\s+(?:and|und|to|bis)\s+|[–-])\d+)*/u.exec(sentence) || [];
    if (!named || new RegExp(`(?:Table|Tab\\.|Tabelle) ${number} says`).test(noted)) continue;
    const tells = (look) => tables.length > 0 && tables.every((t) => t.tells?.has(look));
    const marks = found.filter((name) => (name === 'bold' ? partly && !tells('bold') : name === 'a line below' ? !tells('underlined') : name !== 'a colour' || hasColours));
    if (marks.length) notes.push({ kind: 'advice', element: x, event: piecesOf(x).find((p) => p.file), text: `The text says of ${named} that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
  }
  return notes;
}

module.exports = { advice, marksIn, tellNumbersByLook };
