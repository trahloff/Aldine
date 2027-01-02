/**
 * Places in a file that TeX wrote again after it had read it: beamer keeps the
 * text of each fragile frame in the same .vrb. The record tells of lines that
 * are gone by the end, and what stands there now is another frame's.
 */
const { placeOf } = require('./record.js');

const WORD = /^[A-Za-z0-9]{2,}$/;
/** So many of the words that are found in a line speak for it, for each that is not: one in an argument has the place of the argument's end. */
const SURE = 4;
/** More than any frame has words: each of them has to be there. */
const ALL = 1e9;

/** The last line the record tells of in each file: Map. */
function lastLines({ events, streams }) {
  const last = new Map();
  const see = ({ file, line }) => { if (file && !(last.get(file) >= line)) last.set(file, line); };
  for (const e of events) if (e) see(e);
  for (const { pieces } of streams) for (const p of pieces) if (p.kind === 'G') see(p);
  return last;
}

/**
 * Finds the places in such files where the author typed them, or gives them up:
 * a place that is not certain becomes that of no file. `names`: the files TeX
 * opened for writing more than once; no .vrb is one of the
 * author's, however often it was written.
 */
function settleRewritten(record, source, names) {
  const last = lastLines(record);
  record.files.forEach((name, file) => {
    if (!name || !last.has(file) || !source.nameOf(file)) return;
    const isNamed = names.some((one) => `/${name}`.endsWith(`/${one.replace(/^\.\//, '')}`));
    if (isNamed || /\.vrb$/.test(name)) settle(record, source, file);
  });
}

function settle(record, source, file) {
  const { events } = record;
  // what was read from it between two places in other files of the author was the same text
  const groups = [{ from: 0, frame: null, events: [], pieces: [], words: [] }];
  let frame = null;
  events.forEach((e, moment) => {
    if (!e) return;
    if (e.file === file) {
      const group = groups.at(-1);
      group.events.push(e);
      // a frame may hold a picture and no word
      if (e.code === 'X' && /^G\b/.test(e.text)) group.words.push({ group, line: e.line, text: '\\includegraphics', isCall: true });
      return;
    }
    if (!source.nameOf(e.file)) return;
    if (e.code === 'V' && e.text === 'frame') frame = e;
    if (groups.at(-1).events.length || groups.at(-1).frame !== frame) groups.push({ from: moment, frame, events: [], pieces: [], words: [] });
  });
  let at = 0;
  for (const { pieces } of record.streams) {
    let word = null;
    for (const p of pieces) {
      if (p.kind !== 'G' || p.file !== file) { word = null; continue; }
      while (at && groups[at].from > p.moment) at--;
      while (groups[at + 1]?.from <= p.moment) at++;
      const group = groups[at];
      group.pieces.push(p);
      const text = record.meanings.get(`${p.font} ${p.code}`) || String.fromCharCode(p.code);
      if (!/^[A-Za-z0-9]$/.test(text)) { word = null; continue; }
      if (word?.line === p.line && word.group === group) word.text += text;
      else group.words.push(word = { group, line: p.line, text });
    }
  }
  /**
   * How many of the words stand in the lines of a file, each `down` lines
   * further down; 0 when too many do not. One in an argument over several lines,
   * as all of a verbatim is, has the place of its end: then an earlier line from
   * `first` on has it, or the end of one and the beginning of the next. A command of the author's own may call for a picture, so that none there says nothing.
   */
  const found = (words, lines, down, first, sure) => {
    const own = words.filter((w) => (w.isCall ? sure === SURE : WORD.test(w.text)));
    const has = own.filter((w) => lines[w.line + down]?.includes(w.text));
    const before = new Map();
    const linesBefore = (end) => { if (!before.has(end)) before.set(end, lines.slice(first, Math.max(first, end)).map((line) => line.trim()).join('')); return before.get(end); };
    const rest = own.filter((w) => !w.isCall && !has.includes(w) && !linesBefore(w.line + down).includes(w.text));
    return has.length >= sure * rest.length ? has.length : 0;
  };
  let isLeft = false;
  for (const group of groups) {
    const { frame: begin } = group;
    const typed = begin ? source.lines(begin.file) : [];
    // beamer writes a title that stands behind \begin{frame} as a line of its own before the others
    const [best] = (begin ? [0, -1] : []).map((n) => ({ down: begin.line + n, times: found(group.words, typed, begin.line + n, begin.line, SURE) })).sort((a, b) => b.times - a.times);
    const down = best?.times ? best.down : null;
    if (down === null && found(group.words, source.lines(file), 0, 1, ALL)) { isLeft = true; continue; }
    for (const x of [...group.events, ...group.pieces]) {
      const line = down === null ? 0 : x.line + down;
      const isKnown = typed[line] !== undefined && line >= begin?.line;
      // in the line of \begin{frame} the title stands in another column
      const column = isKnown && line > begin.line ? x.place - placeOf(x.line, 0) : 0;
      x.file = isKnown ? begin.file : 0;
      x.line = isKnown ? line : 0;
      x.place = placeOf(x.line, column);
      if (x.code && x.kind === undefined) x.column = column;
    }
  }
  if (!isLeft) source.forget(file);
}

module.exports = { settleRewritten };
