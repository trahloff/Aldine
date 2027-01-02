/**
 * What the author is told: each thing once, with all its places, and what to do
 * about it. The rules that find something say what is wrong; here notes of one
 * kind become one, and each gets the advice that its own words do not hold.
 */

const list = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** A long list by its first names. */
const few = (names, most = 6) => list(names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names);

const NAME = /^(\p{L}+\.?) ([\p{L}\d.]+)$/u;
/** Tables or figures by their names, "Tables 2, 3 and 5"; by their number when one has no name. */
function named(names, what) {
  const parts = names.map((name) => NAME.exec(name || ''));
  return parts.every((p) => p && p[1].toLowerCase() === parts[0][1].toLowerCase()) ? `${what[0].toUpperCase()}${what.slice(1)} ${few(parts.map((p) => p[2]), 8)}` : `${names.length} ${what}`;
}
const tablesOf = (names) => named(names, 'tables');

/** What several notes of one kind say together, by `same`; each gets their list. */
const TOGETHER = {
  head: (all) => ({ text: `${all.length} tables have no header row that was recognised`, mend: 'Write in a comment line above each what it has: % !header = first row where that row names the columns, % !header = none where it has none' }),
  unexplained: (all) => {
    const looks = [...new Set(all.flatMap((n) => n.looks))];
    return { text: `${tablesOf(all.map((n) => n.name))} have numbers ${looks.join(' or ')}, and nothing says what that means, as the caption of another table does. Say it in each caption: then a listener hears it` };
  },
  pictured: (all) => ({ text: `${tablesOf(all.map((n) => n.name))} are pictures, so nobody can go through their rows and columns with a screen reader`, mend: 'Type them as tables, or say all that they hold in their descriptions' }),
  drawnglyph: (all) => ({ text: `${all.length} figures (${few(all.map((n) => n.name), 5)}) show characters that their fonts do not have, so an empty box or nothing stands there`, mend: 'Export the pictures again with a font that has them' }),
  unprinted: (all) => {
    const signs = [...new Map(all.map((n) => [n.sign, n.command]))];
    if (signs.length < 2) return {};
    return { text: `The signs ${list(signs.map(([sign]) => sign))} stand in formulas of the source, but not on the page: LaTeX does not print them there when they are typed directly`, mend: `Write ${list(signs.map(([, command]) => command))} instead` };
  },
  coloured: (all) => ({ text: all[0].text.replace(/^The caption of .*? tells parts of the picture apart/, () => `The captions of ${named(all.map((n) => n.name), 'figures')} tell parts of the pictures apart`) }),
  barely: (all) => {
    // parts of one figure have its name
    const names = [...new Set(all.map((n) => n.name || n))].map((x) => (typeof x === 'string' ? x : null));
    return names.length < 2 ? { text: all[0].text } : { text: all[0].text.replace(/^.*? is told by little more than its labels/, () => `${named(names, 'figures')} are told by little more than their labels`).replace('Describe it, and', 'Describe them, and') };
  },
  nowhere: (all) => {
    const [mail, host] = [all.some((n) => n.isMail), all.some((n) => !n.isMail)];
    return { text: `${all.length} links may open nothing in the PDF, because their addresses lack ${[mail && 'mailto:', host && 'https://'].filter(Boolean).join(' or ')}`, mend: `Write ${[mail && '\\href{mailto:name@example.org}{…}', host && '\\url{https://…}'].filter(Boolean).join(' and ')}` };
  },
  away: (all) => ({ text: `Words at ${all.length} places were not found in the second typeset and are read with the words beside them, the first ${/^".*?"/.exec(all[0].text)?.[0] || ''}`.trim() }),
};

/** The captions of several tables that give the same meaning to a look. */
const marksTogether = (all) => ({ text: all[0].text.replace(/^(The caption of|A note below) .*? says that /, (_, where) => `${where === 'The caption of' ? 'The captions of' : 'Notes below'} ${tablesOf(all.map((n) => n.name))} say that `) });

const OURS = 'That is a fault in Aldine, not in your source. Read this place in the PDF before you share it';

/** What the author can do about a note whose own words do not say it; '' when they do. */
function mendOf({ kind, text }) {
  if (kind === 'slides') return 'Listen to the PDF before you share it. For a text to read instead of slides, the package beamerarticle typesets the same source as a paper';
  if (kind === 'language') return /\bbabel\b/.test(text) ? '' : 'Name it for hyperref too, for example with \\hypersetup{pdflang=de-DE}';
  if (kind === 'order') return 'Choose one of them under Compiler in the project settings';
  if (kind === 'table' && /is a picture/.test(text)) return 'Type it as a table, or say all that it holds in its description';
  if (kind === 'table') return /header/.test(text) ? 'If its first row names the columns, write % !header = first row there' : 'It is read as ordinary text. Written with tabular instead, it is read as a table';
  if (kind === 'drawing') return /axodraw/.test(text) ? '' : 'If one says something the words around it do not, say it in the text';
  if (kind === 'title') return /named after the largest text/.test(text) ? 'If that is wrong, name the paper with \\title' : /has no \\title/.test(text) ? 'Name the paper with \\title and print it with \\maketitle' : 'Print it with \\maketitle';
  if (kind === 'link') return `Write ${/mailto:$/.test(text) ? '\\href{mailto:name@example.org}{…}' : '\\url{https://…}'}`;
  if (kind === 'decoration') return 'If it shows something, describe it instead';
  if (kind === 'glyph') return /^A figure/.test(text) ? 'Export the picture again with a font that has it' : /"[‐‑]"/.test(text) ? 'Write the hyphen as -' : /"[—–“”‘’]"/.test(text) ? "Write dashes as -- or ---, and quotation marks as `` and ''" : 'Use a font that has it, or another sign';
  if (kind === 'heading') return 'Look whether the page shows it. If it does, that is a fault in Aldine: read this place in the PDF before you share it';
  if (kind === 'errors') return /^The document has an error/.test(text) ? 'Correct it, then make the PDF again' : 'Correct them, then make the PDF again';
  if (kind !== 'unsure') return '';
  if (/^Two paragraphs/.test(text)) return 'If \\\\ stands between them in the source, leave an empty line there instead';
  if (/^A formula holds (a|the) sign/.test(text)) return 'Say in the text what it stands for, or use another sign';
  return /Set words in formulas|Look through it|% !header|Close the formula/.test(text) ? '' : OURS;
}

/** Whether nothing has to be done: the author's own choice, a name that the page gives, or what a reader who sees is not told either. */
const isForInformation = ({ kind, text, same }) => kind === 'decoration' || kind === 'answer' || (kind === 'title' && /named after the largest text/.test(text)) || ['unexplained', 'coloured', 'nowhere'].includes(same);

/**
 * The notes of the report: [{ kind, text, mend, open, file, line, page, places }].
 * `rows`: those found, with their places; `same` of one: what it has in common
 * with others that are told together with it. `open`: whether something is left
 * to do; `places`: all of them, when there is more than one.
 */
function notesFor(rows) {
  const out = [];
  for (const own of Map.groupBy(rows, (n) => (n.same || n.check ? `${n.kind} ${n.same || n.check}` : n)).values()) {
    const [first] = own;
    // one picture may be put in twice
    const all = first.same === 'drawnglyph' ? [...new Map(own.map((n) => [n.name, n])).values()] : own;
    const note = { kind: first.kind, text: first.text, mend: first.mend ?? mendOf(first), open: !isForInformation(first), file: first.file, line: first.line, page: first.page };
    if (all.length > 1) {
      const together = /^marks /.test(first.same) ? marksTogether : TOGETHER[first.same];
      if (together) Object.assign(note, together(all));
      else note.text += `. Something like it was found at ${all.length === 2 ? 'another place' : `${all.length - 1} more places`}`;
    }
    const places = [...new Map(own.map(({ file, line, page }) => [`${file} ${line ?? page}`, { file, line, page }])).values()];
    out.push(places.length > 1 ? { ...note, places } : note);
  }
  return out;
}

/** Whether nothing of a report is open: what `passed` and the label PDF/UA-1 both stand for. Questions and doubts are no part of it. */
const isWhole = (report) => !['figures', 'symbols', 'untagged'].some((key) => report[key].length) && report.fonts.every((f) => f.standIn) && !report.notes.some((note) => note.open);

module.exports = { notesFor, mendOf, isWhole };
