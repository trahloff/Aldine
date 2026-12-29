/**
 * What an author can say better: advice beside the faults, for things that no
 * tag can mend. So far one: a table in which bold, a line below or a colour
 * means something. A screen reader reads the bare numbers.
 */
const { each, textOf, piecesOf, isText } = require('./elements.js');
const { BOLD_FONT } = require('./tables.js');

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
  const bold = new Set(piecesOf(table).filter((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text || '')).map((p) => BOLD_FONT.test(fonts[p.font] || '')));
  return bold.size > 1;
}

const tablesPartlyBold = (doc, fonts) => { let is = false; each(doc, (x) => { if (x.role === 'Table' && !is) is = isPartlyBold(x, fonts); }); return is; };
const listed = (marks) => (marks.length > 1 ? `${marks.slice(0, -1).join(', ')} and ${marks.at(-1)} mark` : `${marks[0]} marks`);

/** What the text says of its own frames: "every guest who stays appears in framed text", "the winners are boxed". */
const FRAMES = /\b(?:framed|boxed)\s+(?:text|names?|entries|cells?|numbers?|values?|letters?)\b|\b(?:is|are|appears?|shown|marked|set|highlighted)\s+(?:\p{L}+\s+)?(?:framed|boxed|(?:in|by|with|using)\s+(?:a\s+)?(?:box(?:es)?|frames?))(?!\p{L})/iu;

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
    const captions = x.kids.filter((y) => y.role === 'Caption').map(textOf);
    const below = x.kids.filter((y) => /^(P|L|Note)$/.test(y.role)).map(textOf);
    for (const [texts, where] of [[captions, 'caption'], [below, 'note']]) {
      const { found, what } = marksIn(texts.join(' ').replace(/\s+/g, ' '));
      const marks = found.filter((name) => (name === 'bold' ? tables.some((t) => isPartlyBold(t, fonts)) : name !== 'a colour' || hasColours));
      if (!marks.length) continue;
      const name = /^\s*((?:Table|Tab\.|Tabelle)\s*[\p{L}\d]+(?:[.\d]*\d)?)/iu.exec(captions[0] || '')?.[1].replace(/\s+/g, ' ');
      notes.push({ kind: 'advice', element: x, event: piecesOf(x).find((p) => p.file), text: `${where === 'caption' ? 'The caption of' : 'A note below'} ${name || 'this table'} says that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
      return;
    }
  });
  // "the best is underlined in Tables 1 and 3", said in the running text
  const noted = notes.map((n) => n.text).join(' ');
  const partly = tablesPartlyBold(doc, fonts);
  const visit = (list) => {
    for (const x of list) {
      if (x.float || x.role === 'Note' || !x.kids) continue;
      if (x.role !== 'P') { visit(x.kids); continue; }
      for (const sentence of textOf(x).replace(/\s+/g, ' ').split(/(?<=[.;!?])\s+(?=\p{Lu})/u)) {
        const [named, number] = /\b(?:Tables?|Tabs?\.|Tabellen?)\s*(\d+)(?:(?:,\s*(?:and\s+)?|\s+(?:and|und|to|bis)\s+|[–-])\d+)*/u.exec(sentence) || [];
        if (!named || new RegExp(`(?:Table|Tab\\.|Tabelle) ${number} says`).test(noted)) continue;
        const { found, what } = marksIn(sentence);
        const marks = found.filter((name) => (name === 'bold' ? partly : name !== 'a colour' || hasColours));
        if (marks.length) notes.push({ kind: 'advice', element: x, event: piecesOf(x).find((p) => p.file), text: `The text says of ${named} that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
      }
    }
  };
  visit(doc);
  return notes;
}

module.exports = { advice, marksIn };
