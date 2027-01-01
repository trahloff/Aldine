/**
 * What an author can say better: advice beside the faults, for things that no
 * tag can mend. So far one: a table in which bold, a line below or a colour
 * means something. A screen reader reads the bare numbers.
 */
const { each, element, leaf, textOf, piecesOf, isText, wordsOf } = require('./elements.js');
const { baseName } = require('./fonts.js');
const { nameOfColour } = require('./keys.js');
const { isBoldPiece } = require('./tables.js');
const { OWN } = require('./tongue.js');

const COLOURS = 'green|red|blue|yellow|orange|purple|violet|pink|teal|cyan|magenta|lavender|lilac|olive|brown|gr[ae]y|grüne?[nrs]?|rote?[nrs]?|blaue?[nrs]?|gelbe?[nrs]?|lila|violette?[nrs]?|lavendel|rosa|türkis|braune?[nrs]?|graue?[nrs]?';
const THINGS = 'cells?|entries|numbers?|values?|figures?|text|rows?|columns?|backgrounds?|shading|colou?r|font|type|Zellen?|Werte?|Zahlen?|Einträge|Zeilen?|Spalten?|Hintergrund|Schrift';
const MEANS = '=|:|is|are|indicates?|denotes?|marks?|means?|shows?|represents?|highlights?|flags?|refers?|stands? for|corresponds?|ist|sind|bedeute[nt]|kennzeichne[nt]|markier(?:t|en)|zeig(?:t|en)|steh(?:t|en) für';
/** The same words at the beginning of a sentence too; "in Red River" is no colour. */
const anyCase = (words) => words.split('|').map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
/** The marks an author may name, each with its words in a caption and what the note calls it. */
const MARKS = [
  ['bold', /\bbold(?:face|faced|ed)?\b|\bfett(?:e[nrms]?|gedruckt\p{L}*|druck|schrift)?\b/iu],
  ['italics', /\bitalic(?:s|i[sz]ed)?\b|\bkursiv\p{L}*/iu],
  ['a line below', /\bunderlin(?:e|es|ed|ing)\b|\bunterstr(?:ichen\p{L}*|eichung)/iu],
  ['a colour', new RegExp(`\\b(?:[Ii]n|[Ww]ith|[Bb]y|[Mm]it) (?:light |dark |hell|dunkel)?(?:${COLOURS})\\b(?!\\s+(?:box|frame|line|arrow|curve|circle))|\\((?:${COLOURS})\\)|(?<![\\p{L}-])(?:[Ll]ight |[Dd]ark |[Hh]ell|[Dd]unkel)?(?:${anyCase(COLOURS)})(?: hinterlegt\\p{L}*)?(?:[- ](?:${THINGS}))?\\s*(?:${MEANS})(?!\\p{L})|\\b(?:[Ss]haded|[Cc]olou?red|[Ff]arbig\\p{L}*|[Ss]chattiert\\p{L}*|grau hinterlegt\\p{L}*)\\b`, 'u')],
];
/** "Rows shaded in light gray", "with a blue background", "the red numbers": where the table has that colour, these are the words for it whatever verb the sentence has. "In Red River" names none. */
const LOOK_NAMED = new RegExp(`\\b(?:[Ii]n|[Ww]ith|[Bb]y|[Mm]it) (?:an? |the |einem |einer )?(?:light[ -]?|dark[ -]?|pale |hell|dunkel)?(?:${COLOURS})\\b(?!\\s+(?:box|frame|line|arrow|curve|circle))|(?<![\\p{L}-])(?:${anyCase(COLOURS)})[- ](?:shaded|highlighted|colou?red|cells?|entries|numbers?|values?|rows?|columns?|backgrounds?|shading|text|font|Zellen?|Werte?|Zahlen?|Einträge|Zeilen?|Spalten?|Schrift|Hintergrund|hinterlegt\\p{L}*|unterlegt\\p{L}*|markiert\\p{L}*|hervorgehoben\\p{L}*|gefärbt\\p{L}*)(?!\\p{L})`, 'gu');
/** Without one of these a sentence only names the look of something. */
const MEANING = /\bin (?:bold|italics|kursiv|fett)|\b(?:best|better|worse|worst|second|top|high(?:est|er)|low(?:est|er)|larg(?:est|er)|small(?:est|er)|winn(?:er|ing)|runner-up|significan\p{L}*|improve\p{L}*|indicat\p{L}*|denot\p{L}*|mark(?:s|ed)?|highlight\p{L}*|flag(?:s|ged)?|represent\p{L}*|means?|ours?|bester?|beste[ns]?|zweit\p{L}*|höchst\p{L}*|niedrigst\p{L}*|besser\p{L}*|schlechter\p{L}*|signifikan\p{L}*|kennzeichne\p{L}*|markier\p{L}*|hervorgehoben\p{L}*|bedeute[nt])\b/iu;
/** "Bold entries pass the test": what is said of the numbers in a look is the meaning of the look. */
const OF_NUMBERS = new RegExp(`\\b(?:bold(?:face|faced|ed)?|italic(?:i[sz]ed)?|underlined|shaded|colou?red|${COLOURS})\\s+(?:cells?|entries|numbers?|values?|figures?|rows?|columns?|results?|scores?)\\b|\\b(?:cells?|entries|numbers?|values?|rows?|columns?|results?|scores?)\\s+(?:\\p{L}+\\s+){0,2}in\\s+(?:bold|italics?|${COLOURS})\\b|\\b(?:bold(?:face|faced|ed)?|italics?|italici[sz]ed|underlined?|shaded|fett|kursiv|unterstrichen|schattiert)(?:\\s*,?\\s+(?:where|when|whenever|if|wo|wenn|falls)\\b|(?:\\s+(?:or|and|oder|und)\\s+\\S{1,12})?\\s*:)`, 'iu');
/** "The best results are highlighted" names no look. */
const HIGHLIGHTED = /\bhighlight(?:s|ed|ing)?\b|\bhervorgehoben\p{L}*|\bhervorheb\p{L}*/iu;
const BEST = /\b(?:best|top|winn(?:er|ing)|beste[nrs]?)\b/iu;
const BETTER = /\b(?:better|preferred|besser(?:e[nrs]?)?|bevorzugte?[nrs]?)\b/iu;

/** A word every one of MARKS needs: most captions have none, and those are slow to look for. */
const NAMES_A_LOOK = new RegExp(`bold|fett|itali[csz]|kursiv|underlin|unterstr|shaded|colou?red|farbig|schattiert|hinterlegt|${COLOURS}`, 'i');
/** The marks that sentences of a caption give a meaning to. */
function marksIn(text) {
  const found = [];
  if (!NAMES_A_LOOK.test(text)) return { found, what: 'something' };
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

/** Whether a sentence says that the best numbers are highlighted, but not how. */
const isHighlightSaid = (text) => HIGHLIGHTED.test(text) && text.split(/(?<=[.;!?])\s+(?=\p{Lu}|\p{L}{4})/u).some((sentence) => HIGHLIGHTED.test(sentence) && (BEST.test(sentence) || BETTER.test(sentence)) && !NAMES_A_LOOK.test(sentence));

/** The colours an author may name for letters, by what the writer calls them; an ink near two of them may have either name. */
const LETTERS_IN = { red: /\b(?:red|rote?[nrs]?)\b/iu, green: /\bgreen\b|(?<!\p{L})grüne?[nrs]?\b/iu, blue: /\b(?:blue|blaue?[nrs]?)\b/iu, orange: /\borange\b/iu, brown: /\b(?:brown|braune?[nrs]?)\b/iu, purple: /\bpurple\b/iu, violet: /\bviolett?(?:e[nrs]?)?\b/iu, lavender: /\blavend(?:er|el)\b/iu, lilac: /\b(?:lilac|lila)\b/iu, pink: /\b(?:pink|rosa)\b/iu, magenta: /\bmagenta\b/iu, turquoise: /\b(?:turquoise|türkis)\b/iu, teal: /\bteal\b/iu, cyan: /\bcyan\b/iu, yellow: /\b(?:yellow|gelbe?[nrs]?)\b/iu, olive: /\boliv(?:e|grüne?[nrs]?)\b/iu, grey: /\b(?:gr[ae]y|graue?[nrs]?)\b/iu };
const ALSO = { orange: ['brown'], brown: ['orange'], purple: ['pink'], pink: ['purple'] };
/** Finer names, which only a caption gives, and the hue each is one of. */
const HUE_OF = { violet: 'purple', lavender: 'purple', lilac: 'purple', magenta: 'pink', teal: 'turquoise', cyan: 'turquoise', olive: 'yellow' };
/** What a hue is called too where it is pale: a pale red is pink. */
const PALE = { pink: 'red', lavender: 'blue' };
/** What the colours are that authors call so. */
const LIKE = { red: [[1, 0, 0]], orange: [[1, 0.5, 0], [1, 0.65, 0]], yellow: [[1, 1, 0]], green: [[0, 1, 0], [0, 0.5, 0]], blue: [[0, 0, 1]], brown: [[0.75, 0.5, 0.25]],
  purple: [[0.75, 0, 0.25], [0.5, 0, 0.5]], violet: [[0.5, 0, 0.5]], lavender: [[0.9, 0.9, 0.98], [0.75, 0.5, 0.9]], lilac: [[0.78, 0.64, 0.78]], pink: [[1, 0.75, 0.75], [1, 0.75, 0.8]], magenta: [[1, 0, 1]],
  grey: [[0.5, 0.5, 0.5]], olive: [[0.5, 0.5, 0]], turquoise: [[0.25, 0.88, 0.82]], teal: [[0, 0.5, 0.5]], cyan: [[0, 1, 1]] };
/** How alike two colours are, from 0 to 1, however pale each is: by what they take from white. */
function likeness(a, b) {
  const [x, y] = [a, b].map((rgb) => rgb.map((v) => 1 - v));
  return x.reduce((sum, v, i) => sum + v * y[i], 0) / (Math.hypot(...x) * Math.hypot(...y) || 1);
}
const likenessTo = (rgb, name) => Math.max(...LIKE[name].map((x) => likeness(rgb, x)));
/** Less than this between two likenesses is no difference. */
const SAME = 0.03;
/** Which of the colours a text names one is, whose hue is `hue`; null where two of them fit. `said`: that text. */
function namedColour(rgb, hue, names, said) {
  const isPale = Math.max(...rgb) + Math.min(...rgb) > 1.5;
  const fit = names.filter((name) => { const own = HUE_OF[name] || name; return own === hue || !!ALSO[own]?.includes(hue) || (isPale && PALE[name] === hue); });
  if (fit.length < 2) return fit[0] || null;
  const byLikeness = fit.map((name) => [name, likenessTo(rgb, name)]).sort((a, b) => b[1] - a[1]);
  const best = byLikeness.filter(([, n]) => byLikeness[0][1] - n < SAME).map(([name]) => name);
  if (best.length === 1) return best[0];
  // "lavender/lilac" are two words for one
  const at = (name) => said.search(LETTERS_IN[name]);
  best.sort((a, b) => at(a) - at(b));
  const isOne = best.slice(1).every((name, i) => new RegExp(`(?:${LETTERS_IN[best[i]].source})\\s*(?:/|\\(|or\\b|oder\\b)\\s*(?:${LETTERS_IN[name].source})`, 'iu').test(said));
  return isOne ? best[0] : null;
}
/** What is said once for a row that looks so from end to end. */
const ALL = { bold: 'all bold', red: 'all red', green: 'all green', blue: 'all blue', orange: 'all orange', brown: 'all brown', purple: 'all purple', pink: 'all pink', turquoise: 'all turquoise', yellow: 'all yellow',
  'light red': 'all light red', 'light green': 'all light green', 'light blue': 'all light blue', 'light orange': 'all light orange', 'light brown': 'all light brown', 'light purple': 'all light purple', 'light pink': 'all light pink', 'light turquoise': 'all light turquoise', 'light yellow': 'all light yellow',
  italic: 'all italic', shaded: 'all shaded', violet: 'all violet', lavender: 'all lavender', lilac: 'all lilac', magenta: 'all magenta', teal: 'all teal', cyan: 'all cyan', grey: 'all grey', olive: 'all olive',
  'dark red': 'all dark red', 'dark green': 'all dark green', 'dark blue': 'all dark blue', 'dark orange': 'all dark orange', 'dark brown': 'all dark brown', 'dark purple': 'all dark purple', 'dark pink': 'all dark pink', 'dark turquoise': 'all dark turquoise', 'dark yellow': 'all dark yellow' };
/** The same where the name before the numbers looks otherwise. */
const ALL_NUMBERS = { bold: 'all numbers bold', italic: 'all numbers italic' };
/** The hue of a colour, without its shade; a grey that is neither the black of the text nor the white of the page has one too. */
function hueOf(rgb) {
  if (!rgb) return null;
  const [least, most] = [Math.min(...rgb), Math.max(...rgb)];
  return withoutShade(nameOfColour(rgb)) || (most - least < 0.03 && most > 0.25 && least < 0.97 ? 'grey' : null);
}
const withoutShade = (name) => name?.replace(/^(?:light|dark) /, '');
const isColour = (word) => word === 'shaded' || withoutShade(word) in LETTERS_IN;
/** What a caption calls the shades of a colour, from the darkest to the lightest: ['green', 'light green']. */
function shadesIn(text, name) {
  const found = new Set([...text.matchAll(new RegExp(`(?:\\b(light|pale|dark)(?:er)?[\\s-]+)?(?:${LETTERS_IN[name].source})`, 'giu'))].map(([, shade]) => (shade || '').toLowerCase().replace('pale', 'light')));
  const shades = ['dark', '', 'light'].filter((shade) => found.has(shade)).map((shade) => `${shade} ${name}`.trim());
  // "light" and "dark" are only said of the plain names
  return !(name in HUE_OF || name === 'grey') ? shades : shades.length === 1 ? [name] : [];
}
/** A sentence that says of the ground of cells only that there is one. */
const isShadedSaid = (text) => text.split(/(?<=[.;!?])\s+(?=\p{Lu}|\p{L}{4})/u).some((sentence) => /\b(?:shaded|shading)\b|(?<!\p{L})(?:schattiert|hinterlegt)\p{L}*/iu.test(sentence) && !colourWords(sentence).length);
/** The colours a text names. */
const colourWords = (text) => Object.keys(LETTERS_IN).filter((name) => LETTERS_IN[name].test(text));
/** What a \definecolor says, as red, green and blue; null for a model that is not read. */
function colourOf(model, spec) {
  if (model === 'HTML') return /^[\da-f]{6}$/i.test(spec) ? [0, 2, 4].map((i) => parseInt(spec.slice(i, i + 2), 16) / 255) : null;
  const n = spec.split(',').map(Number);
  if (n.some(Number.isNaN)) return null;
  if (model === 'gray' && n.length === 1) return [n[0], n[0], n[0]];
  if (n.length !== 3) return null;
  return model === 'rgb' ? n : model === 'RGB' ? n.map((v) => v / 255) : null;
}
const defined = new WeakMap();
/** The colours an author defines under a name that is the word for one: [[name, [red, green, blue]]]. */
function definedColours(source) {
  if (!source) return [];
  if (!defined.has(source)) {
    const out = [];
    for (const file of source.own()) for (const line of source.lines(file)) for (const [, name, model, spec] of line.replace(/(?<!\\)%.*/, '').matchAll(/\\(?:definecolor|providecolor)\s*\{\s*([a-z ]+?)\s*\}\s*\{(\w+)\}\s*\{([^{}]+)\}/gi)) {
      const words = inWords(name);
      const rgb = colourWords(words).length === 1 && /^(?:(?:light|dark) )?\p{L}+$/iu.test(words) && colourOf(model, spec.trim());
      if (rgb) out.push([words, rgb]);
    }
    defined.set(source, out);
  }
  return defined.get(source);
}
/** The colours that sentences of a caption give a meaning to. */
const coloursIn = (text) => Object.keys(LETTERS_IN).filter((name) => text.split(/(?<=[.;!?])\s+(?=\p{Lu}|\p{L}{4})/u).some((sentence) => LETTERS_IN[name].test(sentence) && (marksIn(sentence).found.includes('a colour') || (sentence.match(LOOK_NAMED) || []).some((words) => LETTERS_IN[name].test(words)))));

/** "We use different colours to represent": which they are the words say that are set in them. */
const BY_COLOUR = /\bcolou?rs?\b[^.;]{0,40}\b(?:represent|denote|indicate|mark|show|distinguish|mean|stand for|correspond)|\b(?:represent|denote|indicate|mark|show|highlight)\w*[^.;]{0,60}\bcolou?rs?\b/iu;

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
const asOwn = (words) => words.replace(/\p{L}[\p{L}\p{M}]*/gu, (w) => w + OWN);
const RUN_ON = /\b(light|dark)(?=(?:red|green|blue|orange|brown|purple|pink|turquoise|yellow|gr[ae]y)\b)|(?<!\p{L})(hell|dunkel)(?=(?:rot|grün|blau|gelb|orange|braun|violett|lila|rosa|türkis|grau))/giu;
/** "lightgreen" and "hellgrün" in two words, with the English ones for the shade. */
const inWords = (text) => text.replace(RUN_ON, (_, own, german) => `${own || (/^h/i.test(german) ? 'light' : 'dark')} `);
function wordsAround(x) {
  const [captions, below] = [/^Caption$/, /^(P|L|Note)$/].map((is) => inWords(x.kids.filter((y) => is.test(y.role)).map(textOf).join(' ').replace(/\s+/g, ' ')));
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
    list.forEach((x, i) => {
      if (x.float || x.role === 'Note' || !x.kids) return;
      if (x.role !== 'P') { visit(x.kids); return; }
      const text = textOf(x);
      // a table without a caption is the one the words beside it speak of
      const beside = [list[i + 1], list[i - 1]].filter((y) => y?.role === 'Table');
      if (!beside.length && !/tab/i.test(text)) return;
      /** The tables the sentence before speaks of. */
      let before = [];
      for (const sentence of text.replace(/\s+/g, ' ').split(/(?<=[.;!?])\s+(?=\p{Lu})/u)) {
        const isOfAll = OF_ALL.test(sentence);
        const isOfNumbers = OF_NUMBERS.test(sentence) && !/\b(?:Fig|Abb|Eq|Sec|Alg)/.test(sentence);
        const named = isOfAll ? [...byNumber.values()].flat() : [...namedIn(sentence)].flatMap((n) => byNumber.get(n) || []);
        const isOfTable = isOfAll || /\bTab/.test(sentence);
        if (/\b(?:Fig|Abb)/.test(sentence)) before = [];
        const tables = isOfTable ? named : isOfNumbers ? (before.length ? before : beside) : [];
        if (isOfTable) before = named;
        if (!isOfTable && !tables.length) continue;
        const { found, what } = marksIn(sentence);
        if (found.length) out.push({ x, sentence, found, what, tables });
      }
    });
  };
  visit(doc);
  return out;
}

/** "In all tables the best is bold": what is said of every table. */
const OF_ALL = /\b(?:all|every|each|the following|our)\s+(?:(?:of\s+)?(?:the|our|these)\s+)?(?:\p{L}+\s+)?tables?\b(?!\s*\d)|\b(?:throughout|in)\s+(?:the|our)\s+tables\b(?!\s*\d)|\b(?:allen|sämtlichen)\s+Tabellen\b/iu;
/** The names right over the columns of a table that hold numbers, and the titles of its groups of rows: { columns, titles }. */
function namesOver(table) {
  const rows = [];
  each([table], (x) => { if (x.role === 'TR') rows.push(x.kids.filter((c) => /^T[DH]$/.test(c.role))); });
  /** For each column what stands lowest in the head, and the row up to which a cell from above reaches. */
  const [names, reach] = [[], []];
  const [found, titles] = [new Set(), new Set()];
  for (const [n, cells] of rows.entries()) {
    const isHead = cells.every((c) => c.role === 'TH');
    let at = 0;
    for (const c of cells) {
      while (reach[at] > n) at++;
      // mIoU (%) ↑ is mIoU
      const words = textOf(c).replace(/[↑↓]/g, '').replace(/\s+/g, ' ').trim().replace(/(\S) ?[([][^()[\]]*[)\]]$/, '$1');
      const end = Math.min(at + (c.columns || 1), 200);
      for (; at < end; at++) {
        reach[at] = n + (c.rows || 1);
        // a title below the names, over some columns or all, is that of the rows below it
        if (isHead) { if (c.columns === 1 || !names[at]) names[at] = words; else titles.add(words); } else if (c.role === 'TD' && names[at] && /^[\u2212+-]?\d/.test(words)) found.add(names[at]);
      }
    }
  }
  return { columns: found, titles };
}
/**
 * What gives bold and underlined numbers of a table a meaning where its own words do not:
 * the caption of another table, if it speaks of all tables or the two have the
 * same kind of columns, at least half of their names and more than one. Only the best values are
 * the same in both: "bold where p < 0.05" is said of the tests of one table.
 */
function captionsElsewhere(doc) {
  const said = [];
  each(doc, (x) => {
    if (!x.float || !x.kids) return;
    const words = wordsAround(x).map(([own]) => own);
    const marks = words.flatMap((own) => marksIn(own).found).filter((name) => name !== 'a colour');
    const tables = marks.length ? x.kids.filter((y) => y.role === 'Table') : [];
    if (tables.length) said.push({ marks, tables, names: tables.map(namesOver), isOfBest: words.some((own) => / values$/.test(marksIn(own).what)), isOfAll: words.some((own) => own.split(/(?<=[.;!?])\s+(?=\p{Lu})/u).some((sentence) => OF_ALL.test(sentence) && marksIn(sentence).found.length)) });
  });
  /** `isAny`: whatever they say, of whichever table. */
  return (table, isAny = false) => {
    if (!said.length) return [];
    if (isAny) return [...new Set(said.filter((y) => !y.tables.includes(table)).flatMap((y) => y.marks))];
    const own = namesOver(table);
    const isLike = (names) => ['columns', 'titles'].some((of) => { const shared = [...own[of]].filter((name) => names[of].has(name)).length; return shared > 1 && shared >= own[of].size / 2; });
    return [...new Set(said.filter((y) => !y.tables.includes(table) && (y.isOfAll || (y.isOfBest && y.names.some(isLike)))).flatMap((y) => y.marks))];
  };
}

/** Whether a web page shows these looks, as it does not a colour. */
const seen = (looks) => ({ isSeen: looks.every((word) => /^(?:all (?:numbers )?)?(?:bold|italic|underlined):?$/.test(word)), isUnderlined: looks.some((word) => /underlined/.test(word)) });
/** Whether a line is drawn right below all of some characters, as \\underline and \\uline set it; `rules`: the lines of each page. No line of the table, which is wider than what is `around` them in the cell: one line may go below 1.0 ± 0.2. */
function isUnderlined(pieces, rules, around = pieces) {
  const text = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
  if (!text.length || new Set(text.map((p) => p.stream)).size > 1) return false;
  const [x0, x1, y, size] = [Math.min(...text.map((p) => p.px)), Math.max(...text.map((p) => p.px2)), Math.min(...text.map((p) => p.py)), text[0].size];
  const beside = around.filter((p) => isText(p) && p.text && p.px !== undefined && p.stream === text[0].stream);
  const [left, right] = [Math.min(x0, ...beside.map((p) => p.px)), Math.max(x1, ...beside.map((p) => p.px2))];
  const below = (rules.get(text[0].stream) || []).filter(({ box }) => box[3] < y + 0.02 * size && box[1] > y - 0.45 * size && box[3] - box[1] < 0.12 * size && box[0] > left - 0.3 * size && box[2] < right + 0.3 * size && box[2] > x0 && box[0] < x1);
  // \\uline draws a piece of the line below each character
  let reached = x0;
  for (const { box } of below.sort((p, q) => p.box[0] - q.box[0])) if (box[0] < reached + 0.15 * size) reached = Math.max(reached, box[2]);
  return below.length > 0 && reached > x1 - 0.15 * size;
}

/** Fonts for italics: cmti10, ecti1000, SFTI1000, ptmri8t, LMRoman10-Italic. */
const ITALIC_FONT = /^(?:cm|ec|sf|tc|la|t[1-5])(?:b?x?ti|bxsl|sl|itt|si)\d|^p[a-z]{2}b?r?i[78]|^p[a-z]{2}(?:r|b|m|l)[io][78]?|ital|obli|slant/i;
const isFigure = (p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text || '');
const hasNumber = (pieces) => pieces.some((p) => isText(p) && /\p{N}/u.test(p.text || ''));
/** A leaf cut where its letters change to bold and back: **12** (34). Signs between belong to what stands before them, a bracket to what it opens. */
const partsByWeight = (k, isBold) => partsBy(k, isBold, (p) => isText(p) && /\p{N}/u.test(p.text || ''));
/** The words of a leaf in a Span that is told as `tells` says, but not the links behind them: a link within words that are told for others is none to a listener. */
function beforeLink(k, tells) {
  const at = (k.pieces || []).findIndex((p) => p.link);
  const own = at > 0 && k.pieces.slice(0, at).some((p) => isText(p) && p.text?.trim()) ? leaf(k.pieces.slice(0, at)) : k;
  return [element('Span', [own], tells(own)), ...(own === k ? [] : [leaf(k.pieces.slice(at))])];
}
/** The same for any look; `counts`: what each part must hold. */
function partsBy(k, isBold, counts) {
  const parts = [];
  for (const [i, p] of k.pieces.entries()) {
    const next = isFigure(p) ? p : /^[([{]$/.test(p.text || '') ? k.pieces.slice(i).find(isFigure) : null;
    if (!parts.length || (next && parts.at(-1).weight !== undefined && isBold(next) !== parts.at(-1).weight)) parts.push({ pieces: [] });
    parts.at(-1).pieces.push(p);
    if (next) parts.at(-1).weight ??= isBold(next);
  }
  return parts.length > 1 && parts.every((x) => x.weight === undefined || x.pieces.some(counts)) ? parts.map((x) => leaf(x.pieces)) : [k];
}

/**
 * Bold, underlined and coloured numbers in a table whose caption, a note below it, or
 * the text says what that means: a listener hears which they are, "bold 0.21". Not
 * where all numbers of the table look so. A row that is bold from end to end
 * says so once, at its first words, and 1.0 ± 0.2 is one number.
 */
function tellNumbersByLook(doc, fonts, pieces, source) {
  /** What is painted behind cells, by page. */
  const backs = Map.groupBy(pieces.filter((p) => p.kind === 'R' && p.box && p.shapes?.length === 1 && p.shapes[0].op === 'f' && p.shapes[0].path?.length === 1 && p.shapes[0].colour && p.box[3] - p.box[1] > 4), (p) => p.stream);
  const known = new Map();
  const backOf = (p) => { if (!known.has(p)) known.set(p, findBack(p)); return known.get(p); };
  const findBack = (p) => {
    const [x, y] = [(p.px + p.px2) / 2, p.py + 0.25 * p.size];
    return (backs.get(p.stream) || []).findLast(({ box, order }) => order < p.order && x > box[0] && x < box[2] && y > box[1] && y < box[3])?.shapes[0].colour;
  };
  const rules = Map.groupBy(pieces.filter((p) => p.kind === 'R' && p.box), (p) => p.stream);
  const isBold = (p) => isBoldPiece(p, fonts);
  const isItalic = (p) => ITALIC_FONT.test((fonts[p.font] || '').replace(/[+-]\d+$/, '')) || (!!p.pdfFont?.dict && /ital|obli|slant/i.test(String(baseName(p.pdfFont.dict))));
  /** What else the cell of a part holds. */
  const cellOf = new Map();
  const isBoldAll = (x) => piecesOf(x).filter(isFigure).every(isBold);
  const holders = (cell) => [cell, ...cell.kids.filter((k) => k.role === 'P')];
  const inText = saidInText(doc);
  const elsewhere = captionsElsewhere(doc);
  const inkOf = (p) => (p.link ? null : hueOf(p.ink));
  /** The words of a caption that are set in a colour each: "green substitutions, blue deletions". */
  const tellLegend = (x) => {
    const names = new Set();
    if (!BY_COLOUR.test(textOf(x))) return names;
    x.kids = x.kids.flatMap((k) => (k.pieces ? partsBy(k, (p) => inkOf(p) || '', isFigure) : [k])).map((k) => {
      const first = k.pieces?.find(isFigure);
      const ink = first && inkOf(first);
      if (!ink || !(ink in LETTERS_IN)) return k;
      const name = namedColour(first.ink, ink, colourWords(textOf(x)), textOf(x)) || ink;
      names.add(name);
      // the comma after it has the colour of the sentence
      const end = k.pieces.findLastIndex((p) => isFigure(p) || inkOf(p) === ink) + 1;
      const word = element('Span', [leaf(k.pieces.slice(0, end))], { alt: `${name} ${wordsOf(k.pieces.slice(0, end)).trim()}`, isNumberInLook: true });
      return end < k.pieces.length ? [word, leaf(k.pieces.slice(end))] : [word];
    }).flat();
    return names;
  };
  /** The grounds a caption or a note names by painting the name in one, "\colorbox{calm}{Lavender} marks": { ground: its name }. */
  const keyOf = (x) => {
    const key = new Map();
    for (const own of x.kids) if (/^(?:Caption|P|L|Note)$/.test(own.role)) {
      const boxes = [];
      for (const p of piecesOf(own)) if (isText(p) && p.text?.trim() && p.px !== undefined) {
        const rgb = backOf(p);
        if (boxes.length && String(boxes.at(-1).rgb) === String(rgb)) boxes.at(-1).pieces.push(p); else boxes.push({ rgb, pieces: [p] });
      }
      for (const { rgb, pieces: own } of boxes) if (hueOf(rgb) || (rgb && Math.max(...rgb) - Math.min(...rgb) > 0.05)) {
        const words = inWords(wordsOf(own));
        const names = colourWords(words);
        const shades = names.length === 1 ? shadesIn(words, names[0]) : [];
        // "\colorbox{calm}{Best}": what the author calls the cells
        const name = names.length ? null : /^\s*(\p{L}[\p{L}\p{N}\s-]{1,22}[\p{L}\p{N}])\s*$/u.exec(words)?.[1].replace(/\s+/g, ' ');
        if (shades.length === 1) key.set(String(rgb), shades[0]); else if (name && name.split(' ').length < 4) key.set(String(rgb), /^bold(?:face|faced)?$/i.test(name) ? 'bold' : /^underlined?$/i.test(name) ? 'underlined' : name);
      }
    }
    const inCells = new Map(x.kids.filter((y) => y.role === 'Table').flatMap(piecesOf).filter(isFigure).map(backOf).filter(Boolean).map((rgb) => [String(rgb), rgb]));
    // a colour the author defines by its name is that one
    const said = wordsAround(x).map(([words]) => words).join(' ');
    if (inCells.size) for (const [name, rgb] of definedColours(source)) {
      const own = shadesIn(name, colourWords(name)[0])[0];
      const cell = [...inCells].find(([, other]) => other.every((v, i) => Math.abs(v - rgb[i]) < 0.005))?.[0];
      if (cell && !key.has(cell) && ![...key.values()].includes(own) && shadesIn(said, withoutShade(own)).includes(own)) key.set(cell, own);
    }
    // where the cells have another tint than the caption it is no key
    return new Map([...key].filter(([rgb]) => inCells.has(rgb)));
  };
  /** "The rows of our mill are shaded": the look of the painted cells of a table that has one ground only. */
  const shadedIn = (table) => {
    const grounds = new Set();
    each([table], (c) => { if (c.role === 'TD') for (const p of piecesOf(c)) if (isFigure(p) && (backOf(p) || []).some((v) => v < 0.98)) grounds.add(String(backOf(p))); });
    return grounds.size === 1 && ['shaded', (x) => { const own = piecesOf(x).filter(isFigure); return own.length > 0 && own.every((p) => grounds.has(String(backOf(p)))); }];
  };
  /** The one look some numbers of a table have and others have not, 'bold' or 'a line below'; null where there are two, or a colour. */
  const onlyLookOf = (table) => {
    const numbers = [];
    each([table], (c) => { if (c.role === 'TD') for (const h of holders(c)) for (const k of h.kids) if (k.pieces) for (const part of partsByWeight(k, isBold)) if (hasNumber(part.pieces)) numbers.push(part); });
    if (numbers.some((k) => k.pieces.some((p) => isFigure(p) && (inkOf(p) || (backOf(p) || []).some((v) => v < 0.98))))) return null;
    const isPartly = (is) => numbers.some(is) && !numbers.every(is);
    const looks = [isPartly(isBoldAll) && 'bold', isPartly((k) => isUnderlined(k.pieces, rules)) && 'a line below'].filter(Boolean);
    return looks.length === 1 ? looks[0] : null;
  };
  /** The looks of cells painted in a colour: which of its shades is which the caption says by their order. `names`: the colours it speaks of. */
  const paintedIn = (name, table, said, names, key) => {
    const cells = [];
    each([table], (c) => { if (c.role === 'TD') cells.push(piecesOf(c).filter(isFigure)); });
    if (cells.flat().some((p) => namedColour(p.ink || [0, 0, 0], inkOf(p), names, said) === name)) return [];
    // a pale tint has the hue of the full colour
    const isTint = (rgb) => { const [least, span] = [Math.min(...rgb), Math.max(...rgb) - Math.min(...rgb)]; return (name === 'grey' ? hueOf(rgb) === name : span > 0.06) && namedColour(rgb, name === 'grey' ? name : withoutShade(nameOfColour(rgb.map((v) => (v - least) / span))), names, said) === name; };
    const areOne = (list) => list.every((a) => list.every((b) => likeness(a, b) > 1 - SAME));
    let grounds = [...new Map(cells.flat().map(backOf).filter((rgb) => rgb && !key.has(String(rgb)) && isTint(rgb)).map((rgb) => [String(rgb), rgb])).values()];
    // one word for two colours would say that they are the same
    if (!areOne(grounds)) grounds = grounds.filter((rgb) => likenessTo(rgb, name) > 1 - 2 * SAME);
    const shades = shadesIn(said, name);
    // two greys are often the stripes of a table and one that marks
    if (name === 'grey' && shades.length < 2 && grounds.length > 1) return [];
    if (!grounds.length || !areOne(grounds) || (shades.length > 1 && shades.length !== grounds.length)) return [];
    const byLight = grounds.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])).map(String);
    return shades.map((word, i) => [word, (x) => { const own = piecesOf(x).filter(isFigure).map((p) => String(backOf(p))); return own.length > 0 && own.every((rgb) => (shades.length > 1 ? rgb === byLight[i] : byLight.includes(rgb))); }]);
  };
  const floats = [];
  each(doc, (x) => { if (x.float && x.kids) floats.push(x); });
  const inFloats = new Set(floats.flatMap((x) => x.kids));
  for (const table of new Set(inText.flatMap((y) => y.tables))) if (!inFloats.has(table)) floats.push({ float: true, kids: [table] });
  floats.forEach((x) => {
    const around = wordsAround(x).flatMap(([words]) => marksIn(words).found);
    const coloured = wordsAround(x).flatMap(([words]) => coloursIn(words));
    const hasTable = x.kids.some((y) => y.role === 'Table');
    const key = hasTable ? keyOf(x) : new Map();
    const inKey = new Set([...key.values()].map(withoutShade));
    const isPainted = (word) => (k) => { const own = piecesOf(k).filter(isFigure).map((p) => key.get(String(backOf(p)))); return own.length > 0 && own.every((name) => name === word); };
    const byInk = hasTable ? x.kids.filter((y) => y.role === 'Caption').flatMap((y) => [...tellLegend(y)]) : [];
    for (const table of x.kids.filter((y) => y.role === 'Table')) {
      const marks = [...around, ...inText.filter((y) => y.tables.includes(table)).flatMap((y) => y.found)];
      marks.push(...elsewhere(table).filter((name) => !marks.includes(name)));
      if (!marks.length && !coloured.length && wordsAround(x).some(([words]) => isHighlightSaid(words))) marks.push(...[onlyLookOf(table)].filter(Boolean));
      const said = inText.filter((y) => y.tables.includes(table)).map((y) => y.sentence);
      const colours = [...new Set([...coloured, ...byInk, ...said.flatMap(coloursIn)])].filter((name) => !inKey.has(name));
      const allSaid = [...wordsAround(x).map(([words]) => words), ...said].join(' ');
      const names = [...new Set([...colours, ...colourWords(allSaid)])];
      const isIn = (name) => (p) => !!p.ink && namedColour(p.ink, inkOf(p), names, allSaid) === name;
      const isAllIn = (name) => (k) => piecesOf(k).filter(isFigure).every(isIn(name));
      // what no caption is near enough for stays untold, and the author is asked
      const unsaid = elsewhere(table, true).filter((name) => !marks.includes(name));
      if (unsaid.length) {
        const rows = [];
        each([table], (r) => { if (r.role === 'TR') rows.push(r.kids.filter((c) => piecesOf(c).some((p) => isText(p) && p.text))); });
        // a row in bold from its name on is the sum, a group or the like, and its name says so
        table.unsaid = unsaid.filter((name) => {
          const is = (k) => (name === 'bold' ? isBoldAll(k) : isUnderlined(piecesOf(k), rules));
          const numbers = rows.flatMap((cells) => { const isRow = cells.length > 1 && cells.every(is); return cells.filter((c) => c.role === 'TD').flatMap(holders).flatMap((h) => h.kids).filter((k) => k.pieces && hasNumber(k.pieces)).map((k) => ({ isSo: is(k), isRow })); });
          return numbers.some((n) => n.isSo && !n.isRow) && !numbers.every((n) => n.isSo);
        });
      }
      const looks = [
        marks.includes('bold') && ['bold', isBoldAll],
        marks.includes('a line below') && ['underlined', (k) => isUnderlined(k.pieces || piecesOf(k), rules, cellOf.get(k))],
        marks.includes('italics') && ['italic', (k) => piecesOf(k).filter(isFigure).every(isItalic), isItalic],
        ...colours,
        ...colours.flatMap((name) => paintedIn(name, table, allSaid, names, key)),
        ...[...new Set(key.values())].map((word) => [word, isPainted(word)]),
        !key.size && [...wordsAround(x).map(([words]) => words), ...said].some(isShadedSaid) && shadedIn(table),
      ].filter(Boolean).map((look) => (typeof look === 'string' ? [look, isAllIn(look), isIn(look)] : look));
      if (!looks.length) continue;
      const ofKey = new Set([...key.values()].filter((word) => !isColour(word) && word !== 'bold' && word !== 'underlined' && word !== 'italic'));
      const isGround = (word) => isColour(word) || ofKey.has(word);
      const hasColour = looks.some(([word]) => isGround(word));
      const numbers = [];
      const rows = [];
      each([table], (row) => {
        if (row.role !== 'TR') return;
        const own = { cells: row.kids.filter((c) => /^T[DH]$/.test(c.role)), numbers: [] };
        rows.push(own);
        for (const cell of own.cells) if (cell.role === 'TD') for (const x of holders(cell)) {
          for (const [word, is, isSo] of looks) if (word !== 'underlined') x.kids = x.kids.flatMap((k) => (!k.pieces ? [k] : isSo ? partsBy(k, isSo, isFigure) : isGround(word) ? partsBy(k, (p) => is(leaf([p])), isFigure) : hasNumber(k.pieces) ? partsByWeight(k, isBold) : [k]));
          // a number set as a formula, as siunitx sets a bold one: of its look only the colour is not told yet
          const isNumberAlone = (k) => hasColour && k.role === 'Formula' && k.tree?.type === 'mn' && piecesOf(k).some(isFigure);
          const inCell = piecesOf(x);
          // \\underline{$-0.035\,(0.01)$}: no words of the formula tell the line below all of it
          const isLong = (k) => marks.includes('a line below') && k.role === 'Formula' && !isNumberAlone(k) && /^[−+-]?\s?\d/.test(wordsOf(piecesOf(k)).trim()) && !/underlined/.test(k.alt || '');
          x.kids.forEach((k, i) => { cellOf.set(k, inCell); if (k.pieces ? (hasColour ? k.pieces.some(isFigure) : hasNumber(k.pieces)) : isNumberAlone(k) || isLong(k)) own.numbers.push({ kids: x.kids, i, k, cell, said: [], isLong: isLong(k) }); });
        }
        numbers.push(...own.numbers);
      });
      for (const [word, is] of looks) {
        // of words only the colour is told
        const pool = isGround(word) ? numbers.filter((n) => !n.isLong) : numbers.filter(({ k, isLong }) => (k.pieces ? hasNumber(k.pieces) : isLong && word === 'underlined'));
        const found = pool.filter(({ k }) => is(k));
        const isNone = word !== 'bold' || !rows.some(({ cells }) => cells.some((c) => c.role === 'TD' && hasNumber(piecesOf(c)) && isBoldAll(c)));
        if ((!found.length && isNone) || (found.length === pool.length && pool.length)) continue;
        // a legend may set the word "bold" in the ground of the numbers that are bold
        for (const n of found) if (!n.said.includes(word)) n.said.push(word);
        (table.tells ||= new Set()).add(word);
        if (isGround(word)) table.tells.add('a colour');
      }
      for (const [word, is, isSo] of looks) if (word !== 'underlined' && !ofKey.has(word) && table.tells?.has(word)) for (const row of rows) {
        const { cells, numbers: own } = row;
        // a painted row may hold words, and its name is painted with it
        const isPaint = isColour(word) && !isSo;
        const filled = cells.filter((c) => c.role === 'TD' && (isPaint ? piecesOf(c).some(isFigure) : hasNumber(piecesOf(c))));
        if (filled.length < (isPaint && cells[0]?.role === 'TH' && is(cells[0]) ? 2 : 3) || !filled.every(is) || row.isAll?.has(word)) continue;
        // the name before the numbers may look otherwise: then it is said of them alone, of a ground at the first of them
        const isOfAll = cells.slice(0, cells.indexOf(filled[0])).filter((c) => piecesOf(c).some(isFigure)).every(is);
        const all = isOfAll ? ALL[word] : ALL_NUMBERS[word] || ALL[word];
        const start = (isOfAll || ALL_NUMBERS[word] ? cells : cells.slice(cells.indexOf(filled[0]))).filter((c) => c.kids).flatMap(holders).find((h) => h.kids.find((k) => (k.pieces || k.isNumberInLook || k.role === 'Formula') && piecesOf(k).some(isFigure)));
        if (!start) continue;
        (row.isAll ||= new Set()).add(word);
        for (const n of own) n.said = n.said.filter((w) => w !== word);
        if (word === 'bold') for (const c of cells) each([c], (y) => { if (y.role === 'Formula') y.isInBoldRow = true; });
        const at = start.kids.findIndex((k) => (k.pieces || k.isNumberInLook || k.role === 'Formula') && piecesOf(k).some(isFigure));
        const k = start.kids[at];
        // the cell may be a number itself
        const same = own.find((n) => n.k === k);
        if (same) same.said.unshift(`${all}:`);
        else if (k.role === 'Formula') start.kids.splice(at, 1, element('Span', [k], { alt: `${all}: ${k.alt}`, lookBefore: all, isNumberInLook: true, isBold: word === 'bold', ...seen([word]) }));
        else if (k.isNumberInLook) Object.assign(k, { alt: `${all}, ${k.alt}`, ...(k.lookBefore && { lookBefore: `${all}, ${k.lookBefore}` }) });
        else start.kids.splice(at, 1, ...beforeLink(k, (own) => ({ alt: `${all}: ${wordsOf(own.pieces).trim()}`, isNumberInLook: true, isBold: word === 'bold', ...seen([word]) })));
      }
      let last = null;
      for (const n of numbers) {
        const between = last?.kids === n.kids ? wordsOf(n.kids.slice(last.i + 1, n.i).flatMap(piecesOf)) + /^\W*/u.exec(wordsOf(piecesOf(n.k)).trim())[0] : '';
        const goesOn = last?.said.length > 0 && last.said.join() === n.said.join() && /^\s*[±∓(]/u.test(between);
        last = { ...n, said: [...n.said] };
        if (goesOn) n.said = [];
      }
      // from the end: a comma behind a number stays outside
      for (const { kids, i, k, said } of numbers.reverse()) if (said.length) {
        const isBetween = (p) => isText(p) && /^[\s,;]*$/.test(p.text || '');
        // a formula is one number
        const own = k.pieces || [];
        const [from, to] = [own.findIndex((p) => !isBetween(p)), own.findLastIndex((p) => !isBetween(p)) + 1];
        const inner = to - from < own.length ? leaf(own.slice(from, to)) : k;
        const spans = beforeLink(inner, (part) => {
          const words = part.pieces ? wordsOf(part.pieces).trim() : part.alt;
          const told = said.some((word) => ofKey.has(word)) && { marked: `${said.map((word) => (ofKey.has(word) ? asOwn(word) : word)).join(' ')} ${asOwn(words)}` };
          return { alt: `${said.join(' ').replace(/: (?=all )/g, ', ')} ${words}`, ...told, isNumberInLook: true, isBold: /bold/.test(said[0]), ...seen(said) };
        });
        const rest = (list) => (list.length ? [leaf(list)] : []);
        kids.splice(i, 1, ...rest(own.slice(0, Math.max(0, from))), ...spans, ...rest(own.slice(to)));
      }
    }
  });
}

/** A caption that tells the parts of a picture by their colour, "the old mill in red", "the blue curve", of two colours and more; and what else may tell them. */
const PAINTED = new RegExp(String.raw`(?<!\p{L})(?:(?:in|by|as|with)\s+(?:a\s+)?(?:(?:light|dark|pale)[\s-]+)?(${COLOURS})(?![\p{L}-])|(${COLOURS})\s+(?:curves?|lines?|bars?|dots?|points?|arrows?|areas?|regions?|boxes|box|histograms?|shad(?:ing|ed)|colou?r)(?!\p{L}))`, 'giu');
const OTHER_SIGN = /(?<!\p{L})(?:solid|dash|dott?ed|dots?(?!\p{L})|circle|square|triang|cross|diamond|star|marker|hatch|symbol|thick|thin|label|letter|left|right|top|bottom|upper|lower|inner|outer)/iu;
const tellsByColour = (caption) => new Set([...caption.matchAll(PAINTED)].map((m) => (m[1] || m[2]).toLowerCase())).size > 1 && !OTHER_SIGN.test(caption);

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
      const marks = found.filter((name) => (name === 'bold' ? tables.some((t) => !t.tells?.has('bold') && isPartlyBold(t, fonts)) : name === 'a line below' ? !tables.some((t) => t.tells?.has('underlined')) : name === 'italics' ? !tables.some((t) => t.tells?.has('italic')) : name !== 'a colour' || (hasColours && !tables.some((t) => t.tells?.has('a colour')))));
      if (!marks.length) continue;
      const name = /^\s*((?:Table|Tab\.|Tabelle)\s*[\p{L}\d]+(?:[.\d]*\d)?)/iu.exec(wordsAround(x)[0][0])?.[1].replace(/\s+/g, ' ');
      notes.push({ kind: 'advice', same: `marks ${where} ${marks} ${what}`, name, element: x, event: piecesOf(x).find((p) => p.file), text: `${where === 'caption' ? 'The caption of' : 'A note below'} ${name || 'this table'} says that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
      return;
    }
  });
  each(doc, (x) => {
    if (!x.float || !x.kids || notes.some((n) => n.element === x)) return;
    const looks = [...new Set(x.kids.flatMap((y) => (y.role === 'Table' && y.unsaid) || []))];
    if (!looks.length) return;
    const name = /^\s*((?:Table|Tab\.|Tabelle)\s*[\p{L}\d]+(?:[.\d]*\d)?)/iu.exec(wordsAround(x)[0][0])?.[1].replace(/\s+/g, ' ');
    const seenAs = looks.map((look) => (look === 'bold' ? 'in bold' : 'with a line below'));
    notes.push({ kind: 'advice', same: 'unexplained', name, looks: seenAs, element: x, event: piecesOf(x).find((p) => p.file), text: `${name || 'This table'} has numbers ${seenAs.join(' and ')}, and nothing says what that means, as the caption of another table does. Say it in the caption: then a listener hears it` });
  });
  each(doc, (x) => {
    if (!x.float || !x.kids || !x.kids.some((y) => y.role === 'Figure') || x.kids.some((y) => y.role === 'Table')) return;
    const [[caption]] = wordsAround(x);
    if (!tellsByColour(caption)) return;
    const name = /^\s*((?:Figure|Fig\.|Abbildung|Abb\.)\s*[\p{L}\d]+(?:[.\d]*\d)?)/iu.exec(caption)?.[1].replace(/\s+/g, ' ');
    notes.push({ kind: 'advice', same: 'coloured', name, element: x, event: piecesOf(x).find((p) => p.file), text: `The caption of ${name || 'this figure'} tells parts of the picture apart by colour. Not everyone sees colours: if nothing else tells them apart, add a pattern, a marker or a label to each` });
  });
  // "the best is underlined in Tables 1 and 3", said in the running text
  const noted = notes.map((n) => n.text).join(' ');
  const partly = tablesPartlyBold(doc, fonts);
  for (const { x, sentence, found, what, tables } of saidInText(doc)) {
    const [named, number] = /\b(?:Tables?|Tabs?\.|Tabellen?)\s*(\d+)(?:(?:,\s*(?:and\s+)?|\s+(?:and|und|to|bis)\s+|[–-])\d+)*/u.exec(sentence) || [];
    if (!named || new RegExp(`(?:Table|Tab\\.|Tabelle) ${number} says`).test(noted)) continue;
    const tells = (look) => tables.length > 0 && tables.every((t) => t.tells?.has(look));
    const marks = found.filter((name) => (name === 'bold' ? partly && !tells('bold') : name === 'a line below' ? !tells('underlined') : name === 'italics' ? !tells('italic') : name !== 'a colour' || (hasColours && !tells('a colour'))));
    if (marks.length) notes.push({ kind: 'advice', element: x, event: piecesOf(x).find((p) => p.file), text: `The text says of ${named} that ${listed(marks)} ${what}. A listener does not hear that: say it in the text, or mark them with a sign` });
  }
  return notes;
}

module.exports = { advice, marksIn, tellNumbersByLook };
