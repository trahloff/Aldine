/**
 * The writer: a PDF and the record of how it was made (README.md) to a
 * tagged PDF and a report. Reads files, starts nothing.
 */
const path = require('path');
const { Pdf, Str, textOfString } = require('./pdf.js');
const { Fonts, baseName } = require('./fonts.js');
const { readRecord, buildTree, inOutput } = require('./record.js');
const { Source } = require('./source.js');
const { tellColumns } = require('./lua/columns.js');
const { readRaised } = require('./lua/raised.js');
const { settleRewritten } = require('./rewritten.js');
const { place } = require('./place.js');
const { Builder } = require('./build.js');
const { hideCovered } = require('./slides.js');
const { findRunningHeads, readInked } = require('./running.js');
const { finish, shortened } = require('./finish.js');
const { audit, ON_TRIAL } = require('./audit.js');
const { advice } = require('./advice.js');
const { linksToNothing } = require('./targets.js');
const { notesFor, isWhole } = require('./notes.js');
const { listTables } = require('./tablelist.js');
const { Refused } = require('./lua/refused.js');
const { ByPiece } = require('./letters.js');
const { outOfOrder, turnedRound } = require('./order.js');
const { Marker } = require('./marks.js');
const { anyway, gathered, notesOnAsides, Watched } = require('./guard.js');
const { decisionsIn, listed, notesOnAnswers, questionsOf } = require('./open.js');
const { clean, whereShown } = require('./hygiene.js');
const { Typed } = require('./titles.js');
const { StructureWriter } = require('./structure.js');
const { authorsOf } = require('./authors.js');
const { describe } = require('./metadata.js');
const { nameCitations } = require('./citations.js');
const { asConnection, mathml } = require('./mathml.js');
const { speech } = require('./speech.js');
const { inTongue, tellIcons, tellInTongues, pageWords } = require('./tongue.js');
const { hasYear, areNear, languageByLetters, languageOf, languageName, tagOf, languageByWords, isEnglish, outweighs } = require('./languages.js');
const { Passages, markLanguages, markTitles } = require('./passages.js');
const { wordsOfForm } = require('./included.js');
const { wordsOfGraphic } = require('./written.js');
const { mathChar } = require('./mathchars.js');
const { isText, isImage, piecesOf, firstText, wordsOf, textOf, reading, each, isInline } = require('./elements.js');

/** What ∇ is in a paper on geometry, in the languages told. */
const CONNECTION = ['covariant deriv', 'dérivée covariante', 'kovariante ableitung', 'derivada covariante', 'derivata covariante', 'affine connection', 'the connection', 'a connection', 'connection on ', 'connections on ', 'flat connection', 'parallel transport', 'levi-civita', 'connexion', 'zusammenhang auf', 'conexión', 'conexão', 'connessione'];

/** Signs that fonts lack, [{ name, what, times }], as one sentence: { text, isOne, times }, `times` as words for its end. */
function lackedBy(list) {
  const join = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
  const fonts = [...Map.groupBy(list, (e) => e.name || 'here')].map(([name, own]) => [name, [...new Set(own.map((e) => e.what))]]);
  const says = ([name, whats], i) => `${i ? 'the' : 'The'} font ${name} does not have ${join(whats.length > 6 ? [...whats.slice(0, 5), `${whats.length - 5} more`] : whats)}`;
  const times = list.reduce((n, e) => n + e.times, 0);
  return { text: fonts.slice(0, 3).map(says).join(', ') + (fonts.length > 3 ? `, and ${fonts.length - 3} more ${fonts.length > 4 ? 'fonts lack' : 'font lacks'} signs` : ''), isOne: new Set(list.map((e) => e.what)).size < 2, times: times > 1 ? ` (${times} times)` : '' };
}

/** Words outside every tag are listed up to this many places. */
const MAX_UNTAGGED = 50;
/** And as much of the words of each. */
const MAX_TEXT = 200;
const MAX_NAMED = 50;
/** With more characters than this read backwards the PDF would be no use. */
const MAX_BACKWARD = 100;

/** The runs of text on the pages that no element holds, and that are no running head; U+FFFD for a lost sign the PDF calls a blank. */
function untagged(placed, owner, at) {
  const out = [];
  let last = null;
  for (const p of placed.pieces) {
    const lost = isText(p) && p.stream.page && !owner.has(p) && (p.isLost || !inOutput(at[p.moment]));
    if (!lost) { if (isText(p)) last = null; continue; }
    if (last && last.stream === p.stream) last.pieces.push(p);
    else out.push(last = { stream: p.stream, pieces: [p] });
  }
  const all = out.map((x) => ({ page: placed.pages.indexOf(x.stream.page) + 1, text: wordsOf(x.pieces) || (x.pieces.some((p) => p.isLost) ? '\ufffd' : '') })).filter((x) => x.text);
  const rows = all.slice(0, MAX_UNTAGGED).map(({ page, text }) => ({ page, text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)} … (${text.length - MAX_TEXT} characters more)` : text }));
  return { rows, more: all.slice(MAX_UNTAGGED) };
}

/**
 * The words the engine side did not find in its run and that are read with
 * those beside them: [{ text, piece }]. Not those that are read where the page
 * has them, between the words before and after in the same paragraph: nobody
 * has to look there.
 */
function givenAway(pieces, owner, doc) {
  const runs = [];
  let last = null;
  let before = null;
  for (const p of pieces) {
    if (!isText(p)) continue;
    if (!p.isLost || !p.stream.page || !owner.has(p)) {
      if (last) last.after = p;
      last = null;
    } else if (last && last.run[0].stream === p.stream) last.run.push(p);
    else runs.push(last = { run: [p], before });
    before = p;
  }
  if (!runs.length) return [];
  /** Of the texts asked for: the paragraph or cell each is told in, and its place among all that is told. */
  const told = new Map(runs.flatMap(({ run, before: first, after }) => [first, ...run, after]).map((p) => [p, null]));
  const seen = new ByPiece(pieces.length);
  let at = 0;
  const visit = (x, block) => {
    if (x.pieces) { for (const p of x.pieces) if (isText(p) && !seen.has(p)) { seen.set(p, true); if (told.has(p)) told.set(p, { block, at }); at++; } return; }
    for (const k of x.kids || []) visit(k, isInline(x) ? block : x);
  };
  for (const x of doc) visit(x, x);
  const follows = (p, q) => { const [a, b] = [told.get(p), told.get(q)]; return !!a && !!b && a.block === b.block && b.at === a.at + 1; };
  const isInPlace = ({ run, before: first, after }) => [first, ...run, after].every((p, i, all) => !i || (p && all[i - 1] && follows(all[i - 1], p)));
  return runs.filter((x) => !isInPlace(x)).map(({ run }) => ({ text: (wordsOf(run).trim() || run.map((p) => p.text || '').join('').trim()).replace(/\ufffd/g, ''), piece: run[0] })).filter((x) => x.text);
}

/** The tree as text, a line an element: for tests and for people. */
function outline(doc, depth = 0) {
  return doc.map((x) => {
    if (x.pieces) return '';
    const says = /^(P|H\d|Caption|T[DH]|Lbl|Note|Link|Code|Span)$/.test(x.role) && !x.alt ? `: ${textOf(x).slice(0, 110)}` : '';
    // the blanks before a line of code, behind its number, and more than one inside it
    const pieces = x.role === 'Code' ? x.kids.flatMap(piecesOf) : [];
    const wide = pieces.filter((p) => p.indent);
    const indent = wide[0] && /^\d*$/.test(pieces.slice(0, pieces.indexOf(wide[0])).map((p) => p.text || '').join('')) ? wide.shift().indent : 0;
    const gaps = wide.length ? ` gaps=${wide.map((p) => p.indent + 1)}` : '';
    const spans = x.columns > 1 || x.rows > 1 ? ` [${x.columns}x${x.rows}]` : '';
    return `${'  '.repeat(depth)}${x.role}${x.language ? ` lang=${x.language}` : ''}${x.alt ? ` alt=${x.alt}` : ''}${spans}${indent ? ` indent=${indent}` : ''}${gaps}${says}\n${outline(x.kids, depth + 1)}`;
  }).join('');
}

/**
 * Whether what is written in a picture that is a file of its own is told: its
 * axes, legends and other words. Off: too often it cannot be known what of it
 * is missing. What is drawn in the paper itself is told in any case.
 */
const TELLS_FILES = false;

/**
 * `pdf`, `record`: the files' bytes; `dir`: the project; `rootFile`: its main
 * file; `runIn`: the folder in it that TeX ran in, when that is not the main file's; `fonts`: the folder of the free fonts; `glyphs`: TeX Live's
 * glyphtounicode.tex; `rewritten`: the files TeX wrote more than once; `hasOpen`: whether the author has something to do that the typeset told; `tellsFiles`: for tests, in place of TELLS_FILES. Returns { pdf, report, outline, standIns, web }: the report is
 * README.md's without what the comparison adds, `standIns` where on each page
 * stand-in fonts are ({ box, crop }), for the comparison; `web` is what web.js
 * makes the page from.
 */
function tag(given) {
  const { pdf: bytes, dir, rootFile, runIn, fonts: fontsDir, glyphs } = given;
  const record = readRecord(given.record);
  given.record = null; // read, and as large as the rest of a book
  const pdf = new Pdf(bytes);
  const fonts = new Fonts(pdf, fontsDir, glyphs);
  const tree = buildTree(record.events, record.formulas);
  const source = new Source(dir, rootFile, record.files, runIn);
  settleRewritten(record, source, given.rewritten || []);
  const placed = place(pdf, fonts, record, tree.at);
  if (record.engine !== 'pdftex') {
    readRaised(record, source, tree, placed.pieces);
    tellColumns(record, source, tree, placed.pieces);
  }
  const notes = [];
  findRunningHeads(placed.streams, tree.at);
  readInked(placed.streams);
  if (source.isSlides()) hideCovered(placed.streams, (page) => pdf.get(page.dict.get('MediaBox')).map((v) => pdf.get(v)));
  const builder = new Builder({ record, tree, placed, source, notes, wordsOfForm: (form) => wordsOfForm(pdf, fonts, form, 6000) });
  const budget = { bytes: 0 };
  if (given.tellsFiles ?? TELLS_FILES) builder.wordsOfGraphic = (p) => wordsOfGraphic(pdf, fonts, p, (tree) => builder.sayMark(tree), budget);
  const { doc, title, figures, links } = finish(builder, placed, pdf);
  const saidByFile = pdf.get(pdf.root().get('Lang'));
  const language = languageOf(builder.language || (source.uses('polski') ? 'polish' : source.uses('vietnam') ? 'vietnamese' : ''), saidByFile instanceof Str ? textOfString(saidByFile) : '');
  // [spanish,english]{babel} and \selectlanguage{spanish} behind it: most of the paper is in Spanish
  // a German text cites papers in English
  const own = proseWithoutEntries(doc);
  const spoken = language.from === 'document' && builder.language ? languageByWords(own) : null;
  // half in French, half in English: the one that babel names stays
  const weight = spoken?.tag ? outweighs(own, spoken.tag, language.tag) : 0;
  const isSpoken = weight > 3;
  const selected = isSpoken && builder.selected.map(tagOf).find((tag) => tag?.slice(0, 2) === spoken.tag.slice(0, 2));
  if (selected && selected.slice(0, 2) !== language.tag.slice(0, 2).toLowerCase()) Object.assign(language, { tag: selected, from: 'document' });
  // [french,american]{babel} and a text in French from its first word to its last
  else if (isSpoken && !selected && weight > 5 && own.split(/\s+/).length > 300 && !areNear(spoken.tag.slice(0, 2), language.tag.slice(0, 2).toLowerCase())) {
    notes.push({ kind: 'language', text: `The document says it is in ${languageName(language.tag)}, but its words are ${spoken.name}, so the PDF says that. Name the language of the text last in the options of babel` });
    Object.assign(language, { tag: spoken.tag, from: 'words' });
  }
  // [english]{babel} in a paper whose text is Chinese
  const byLetters = language.from === 'document' && !/^(ru|uk|be|bg|sr|mk|kk|mn|ja|ko|zh|el)\b/i.test(language.tag) ? languageByLetters(prose(doc)) : null;
  if (byLetters) Object.assign(language, { tag: byLetters, from: 'words' });
  // acmart writes that every paper is in English
  const isOfClass = language.from === 'document' && !builder.language && !source.own().some((file) => !/\.(cls|clo)$/.test(source.files[file] || '') && source.lines(file).some((line) => /pdflang|\blang\s*=/.test(line)));
  const byWords = (language.from === 'default' || isOfClass) && !builder.language ? languageByWords(prose(doc)) : null;
  if (byWords?.name && (!isOfClass || byWords.tag.slice(0, 2) !== language.tag.slice(0, 2).toLowerCase())) {
    Object.assign(language, { tag: byWords.tag, from: 'words' });
    notes.push({ kind: 'language', text: `The document does not say its language. Its words are ${byWords.name}, so the PDF says that. Name the language with babel, polyglossia or hyperref's pdflang` });
  }
  markTitles(doc, source);
  markLanguages(doc, new Passages(source, language.tag, record));
  if (/^en\b/i.test(language.tag)) nameCitations(doc, source);
  if (given.told !== 'en') tellIcons(doc, language.tag);
  notes.push(...advice(doc, record.fonts, ['xcolor', 'color', 'colortbl'].some((name) => source.uses(name))));
  notes.push(...linksToNothing(doc, pdf, (address) => source.addressAt(address)));
  // a fault in the check must not cost the PDF, but nobody may take it for checked
  const doubts = [];
  try {
    const aux = path.join(dir, path.dirname(rootFile), '.aldine-out', `${path.basename(rootFile).replace(/\.tex$/i, '')}.aux`);
    const found = reading(() => audit({ doc, title, links, placed, record, at: tree.at, dir, aux, lines: (file) => source.lines(file), wordsOfForm: builder.wordsOfForm }));
    for (const note of found) (ON_TRIAL.has(note.check) ? doubts : notes).push(note);
  } catch {
    notes.push({ kind: 'unsure', text: 'This PDF could not be compared with its pages a second time. Look through it before you give it to others' });
  }

  /** The leaf each piece belongs to. */
  const owner = new ByPiece(placed.pieces.length);
  each(doc, (x) => { for (const k of x.kids) if (k.pieces) { k.tag = x.role; for (const p of k.pieces) if (p.kind !== 'G' || !p.running) owner.set(p, k); } });
  const marker = new Marker(pdf, fonts);
  for (const s of placed.streams) if (s.page) marker.mark(s, (p) => owner.get(p) || null);

  const { missing: missingFonts, empty: emptyGlyphs } = clean(pdf, fonts, placed.pages, guessByFont);

  const graphics = new Map();
  each(doc, (x) => { if (x.picture) for (const p of piecesOf(x)) graphics.set(p, x.picture); });
  const fontList = [];
  const standIns = placed.pages.map(() => []);
  for (const { font, page, piece, box } of whereShown(pdf, placed.streams, placed.pages, missingFonts)) {
    const { name, standIn } = missingFonts.get(font);
    let entry = fontList.find((x) => x.name === name);
    if (!entry) fontList.push(entry = { name, standIn, pages: [], graphic: graphics.get(piece)?.graphic ?? null });
    if (!entry.pages.includes(page + 1)) entry.pages.push(page + 1);
    const { dict } = placed.pages[page];
    const crop = pdf.get(dict.get('CropBox') || dict.get('MediaBox')).map((v) => pdf.get(v));
    if (standIn) standIns[page].push({ box, crop });
  }

  const formulas = new Watched();
  each(doc, (x) => { if (x.role === 'Formula') formulas.push(x); });
  new Typed(source).tell(formulas);
  // all rules and checks have read what is told in English
  if (given.told !== 'en') tellInTongues(doc, language.tag, { speech, mathml }, given.onMissing);
  // ∇(C₅) of a graph is no gradient either: only a paper that speaks of one has it
  if (!source.hasWords('gradient') || CONNECTION.some((word) => source.hasWords(word))) for (const x of formulas) if (x.mathml) x.mathml = asConnection(x.mathml);
  const structure = new StructureWriter(pdf, placed.pages, given.told === 'en' ? undefined : pageWords(language.tag));
  structure.document(doc, links);
  if (language.from === 'default' && builder.language) notes.push({ kind: 'language', text: `The language "${builder.language.slice(0, 40)}" is not known here, so the PDF says English` });
  else if (language.from === 'default' && !isEnglish(prose(doc))) notes.push({ kind: 'language', text: 'The source does not name its language and its words do not tell which it is, so the PDF says American English. Name the language with babel, as in \\usepackage[english]{babel}' });
  if (source.isSlides()) notes.push({ kind: 'slides', text: builder.slides ? 'These are slides. The title of each frame is a heading. What a frame uncovers step by step is told once, and a step that replaces something is told whole. Names of sections are told only where a slide shows them' : 'These are slides of a kind this is not made for: titles may be read behind what they stand over, and more may be in a wrong order' });
  const names = gathered('authorsOf', () => authorsOf(source, doc, title.element), () => []);

  const told = new Set();
  for (const { font, page, piece } of whereShown(pdf, placed.streams, placed.pages, emptyGlyphs)) {
    const picture = graphics.get(piece);
    if (!piece || told.has(picture || piece)) continue;
    told.add(picture || piece);
    notes.push({ kind: 'glyph', same: 'drawnglyph', name: picture?.graphic || 'a drawing', text: `A figure${picture?.graphic ? ` (${picture.graphic})` : ''} shows a character its font ${baseName(font)} does not have, so an empty box or nothing stands there`, event: picture?.event || piece, page: page + 1 });
  }
  if (record.engine === 'pdftex' && source.usesAxodraw()) notes.push({ kind: 'drawing', text: 'Package axodraw draws in PostScript, which pdfTeX leaves out: its drawings are missing from the page here, and nothing is said of them. Package axodraw2 or picture files can be used instead' });
  const backward = record.engine === 'pdftex' ? turnedRound(placed.pieces) : [];
  if (backward.length > MAX_BACKWARD) throw new Refused('The document sets text from right to left, which would be read backwards. Typeset it with LuaLaTeX or XeLaTeX for an accessible PDF.', 'direction');
  const backwards = backward.find((p) => !p.isTurned);
  if (backwards) notes.push({ kind: 'order', text: 'Text set from right to left is read backwards here. LuaLaTeX and XeLaTeX tell its order', event: backwards, page: placed.pages.indexOf(backwards.stream.page) + 1 });
  // the writer reads much where it belongs that TeX set elsewhere, the letters of tasks and the lines of a cell: it is no news for an author
  for (const { text, piece } of reading(() => outOfOrder(doc, title.element))) {
    doubts.push({ check: 'place', text: `"${shortened(text)}" is read in another place than the page has it`, event: piece, page: placed.pages.indexOf(piece.stream.page) + 1 });
  }
  // glyph 0 of a font is what it shows for a character it does not have
  const empty = new Map();
  for (const p of placed.pieces) {
    if (!p.empty || !p.stream.page) continue;
    const key = `${p.font} ${p.text}`;
    if (empty.has(key)) empty.get(key).times++;
    else empty.set(key, { times: 1, p, page: placed.pages.indexOf(p.stream.page) + 1 });
  }
  const [shown] = empty.values();
  if (shown) {
    const { text, times } = lackedBy([...empty.values()].map((e) => ({ ...e, name: baseName(e.p.pdfFont.dict), what: e.p.text && e.p.text !== '\ufffd' ? `"${e.p.text.slice(0, 20)}"` : 'one of the characters' })));
    notes.push({ kind: 'glyph', text: `${text}, so the page shows an empty box or nothing${times}`, event: source.typedNear(shown.p.text, shown.p), page: shown.page });
  }

  // Characters a font has no glyph for. LuaTeX's record names them; pdfTeX tells only its log, given.missing, and
  // draws nothing. The words are told as they stand on the page: no character is put back by a guess.
  const left = new Map();
  const addLack = (sign, name, times, event) => {
    if (!sign || sign === '\ufffd' || /\p{C}/u.test(sign) || !/[\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(sign)) return;
    const key = `${name} ${sign}`;
    if (left.has(key)) left.get(key).times += times;
    else left.set(key, { times, name, sign: /\p{M}/u.test(sign) ? `\u25cc${sign}` : sign, raw: sign, event });
  };
  for (const { moment, font, code } of record.lacking) addLack(code <= 0x10ffff ? String.fromCodePoint(code) : '', record.fonts[font], 1, record.events[moment]);
  if (record.engine === 'pdftex') for (const { char, font, times } of given.missing || []) addLack(char, font, times);
  const [gone] = left.values();
  if (gone) {
    const isOld = record.engine !== 'pdftex' && source.asksForT1() && [...left.values()].some((e) => /^\p{L}$/u.test(e.sign));
    const { text, isOne, times } = lackedBy([...left.values()].map((e) => ({ name: e.name, what: `"${e.sign}"`, times: e.times })));
    const at = [...left.values()].map((e) => source.typedBeside(e.raw)).find(Boolean);
    const beside = !at ? '' : at.before && at.after ? `, first between "${at.before}" and "${at.after}"` : at.before ? `, first after "${at.before}"` : `, first before "${at.after}"`;
    const raw = record.engine === 'pdftex' && source.rawInput();
    const cause = isOld ? '. XeLaTeX and LuaLaTeX need package fontspec for the letters of other languages, not \\usepackage[T1]{…}'
      : raw ? `. LaTeX does not read this source as UTF-8, because of \\UseRawInputEncoding in ${raw}. Take that out` : '';
    notes.push({ kind: 'glyph', text: `${text}, so ${isOne ? 'it is' : 'they are'} missing from the page${times}${beside}${cause}`, event: source.typedNear(gone.raw, gone.event) || at });
  }

  const pageOfPiece = (p) => placed.pages.indexOf(p.stream.page) + 1;
  const away = givenAway(placed.pieces, owner, doc);
  for (const { text, piece } of away) {
    notes.push({ kind: 'unsure', same: 'away', text: `"${shortened(text)}" was not found in the second typeset and is read with the words beside it`, event: piece, page: pageOfPiece(piece) });
  }
  for (const p of placed.pieces) {
    if (isImage(p) && p.moment < 0 && p.stream.page && !owner.has(p)) notes.push({ kind: 'unsure', same: 'awaypicture', text: 'A picture was not found in the second typeset, so no tag tells of it', page: pageOfPiece(p) });
  }
  const outside = untagged(placed, owner, tree.at);
  if (outside.more.length) notes.push({ kind: 'unsure', text: `Words at ${outside.more.length} more places are outside every tag, the first on page ${outside.more[0].page}`, page: outside.more[0].page });

  const pageOf = (x) => { const p = x && piecesOf(x).find((q) => q.stream?.page); return p ? placed.pages.indexOf(p.stream.page) + 1 : null; };
  /** The author has none of the files that the typesetting writes. */
  const fileOf = (file) => { const name = source.nameOf(file); return name && !/(?:^|\/)\.aldine-out\/|\.vrb$/.test(name) ? name : null; };
  const where = (event) => ({ file: (event && fileOf(event.file)) || null, line: (event && fileOf(event.file) && event.line) || null });
  // parts of a long table are joined later, and one of them has the header row
  const written = new Set();
  each(doc, (x) => written.add(x));
  const count = (...roles) => roles.reduce((n, r) => n + (structure.counts[r] || 0), 0);
  /** Characters a reader would have to say and nobody can name. In figures and formulas their description is read instead. */
  const symbols = () => {
    const out = new Map();
    const add = (font, code, piece, event) => {
      const key = `${font} ${code}`;
      if (!out.has(key)) out.set(key, { font: record.fonts[font] || '', code, page: piece?.stream.page ? placed.pages.indexOf(piece.stream.page) + 1 : null, ...where(event) });
    };
    each(doc, (x) => {
      for (const k of x.role === 'Formula' ? [] : x.kids) {
        for (const p of k.pieces || []) if (isText(p) && p.unknown !== undefined && !p.text && !(p.pdfFont && guessByFont(p.pdfFont.dict, p.unknown))) add(p.font, p.code, p, p);
      }
    });
    for (const [key, { event, piece }] of builder.unknown) add(...key.split(' ').map(Number), piece, event);
    return [...out.values()];
  };
  // before the notes, one of which says that it failed
  const placeOf = (x) => { const p = piecesOf(x).find((q) => q.file && fileOf(q.file)); return p ? { file: fileOf(p.file), line: p.line || null } : { file: null, line: null }; };
  const all = gathered('listTables', () => listTables(doc, pageOf, placeOf, (file) => source.nameOf(file)), () => ({ tables: [], more: 0 }));
  const unsure = builder.unsureTables || notes.filter((x) => x.same === 'head' && x.element).map(({ element, event }) => ({ element, event, now: 'none', options: [{ answer: 'first row', told: 'The first row names the columns' }, { answer: 'none', told: 'No row names the columns' }] }));
  const decisions = gathered('decisionsIn', () => decisionsIn(doc, pageOf, placeOf, unsure.filter((x) => written.has(x.element)), source.namesInDoubt?.()), () => []);
  const open = gathered('questionsOf', () => questionsOf(decisions, (words) => inTongue(words, language.tag) ?? words, (at) => source.nameOf(at.file)), () => ({ ask: [], more: 0 }));
  notes.push(...notesOnAnswers(builder.answers || [], (at) => source.nameOf(at.file)));
  for (const { said, event } of source.unreadHeaders?.values() || []) notes.push({ kind: 'answer', text: `This answer on a table cannot be read: % !header = ${shortened(said)}`, mend: 'Write it as first row, 2 rows, first column, 2 columns, rows 1, 7 or columns 1, 3, or as none', event });
  notes.push(...notesOnAsides(pageOf));
  const report = {
    version: 1,
    engine: record.engine,
    standard: null,
    title: { text: title.text || 'Untitled', from: title.from },
    language,
    figures: figures.missing.map(({ element: x, label, part, parts, caption, command, times, inFormula, group }) => ({
      ...where(command || x.picture.event), nth: command ? 1 : x.picture.nth, page: pageOf(x), kind: x.picture.kind, graphic: x.picture.graphic, label, part, parts, caption, ...(group && { group }), ...(command && { command: command.typed, times, inFormula }),
    })),
    groups: figures.groups.map(({ group, label, caption, event, parts }) => ({ group, label, caption, ...where(event), parts })),
    described: figures.described,
    named: [...figures.named].slice(0, MAX_NAMED).map(([text, times]) => ({ text, times })),
    decorative: builder.decorative || 0,
    fonts: fontList,
    symbols: symbols(),
    untagged: outside.rows,
    notes: notesFor(notes.filter(({ element: x }) => !x || (written.has(x) && !x.head)).map((note) => ({ ...note, ...where(note.event), page: note.element ? pageOf(note.element) : note.page ?? null }))),
    open,
    decisions: listed(decisions),
    tables: all.tables,
    tablesMore: all.more,
    doubts: doubts.map(({ check, text, event, page }) => ({ check, text, ...where(event), page })),
    counts: {
      headings: count('H1', 'H2', 'H3', 'H4', 'H5', 'H6'), paragraphs: count('P'), lists: count('L'), tables: count('Table'),
      figures: count('Figure'), formulas: count('Formula'), links: count('Link'), notes: count('Note'),
    },
  };
  const isUA = !given.hasOpen && isWhole(report);
  if (isUA) report.standard = 'PDF/UA-1';
  describe(pdf, title.text || 'Untitled', language.tag, { names, isUA });
  const web = { doc, title, language: language.tag, pdf, placed, pages: placed.pages, fonts };
  return { pdf: pdf.save('1.7'), report, outline: outline(doc), standIns, web };
}

/** The words of the document without those of formulas, figures and listings. */
const prose = (list) => list.map((x) => (x.pieces ? wordsOf(x.pieces) : ['Formula', 'Figure', 'Code'].includes(x.role) ? '' : prose(x.kids))).join(' ');

/** The same without the list of references: five entries and more, of which most have a year. */
function proseWithoutEntries(doc) {
  const isOfEntries = (x) => x.role === 'L' && x.kids.length > 4 && x.kids.filter((k) => hasYear(prose([k]))).length > x.kids.length / 2;
  return prose(doc.filter((x) => !isOfEntries(x)));
}

/** The meaning of a code by TeX's own encodings, for its fonts inside figures. */
function guessByFont(font, code) {
  const known = baseName(font).toLowerCase();
  const plainCode = code > 32 && code < 127 && font.get('Subtype')?.name !== 'Type3' && !font.has('Encoding');
  if (!/^(cm|lm)/.test(known) && !plainCode) return '';
  const family = /mi/.test(known) ? 1 : /sy/.test(known) ? 2 : /ex/.test(known) ? 3 : 0;
  return mathChar({ font: '', code: code & 127, family }).text;
}

/**
 * The same as tag(), but a rule that throws costs the formula, table or drawing
 * it was about and not the paper; `record()` gives the record's bytes for each
 * run, `until` when it has to be done, and `faults` are lines for the log.
 */
function tagAnyway(given, record) {
  const { made, faults } = anyway(() => tag({ ...given, record: record() }), given.until);
  return { ...made, faults };
}

module.exports = { tag, tagAnyway, firstText, givenAway };
