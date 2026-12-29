/**
 * The events marks.lua wrote down, as the shared record wants them.
 *
 * The engine only tells when a cell and a row of an alignment end. Where an
 * alignment, its rows and its cells begin follows from the nesting level of the
 * other events: with the alignment itself at level a, its rows are at a + 1 and
 * what stands in a cell is at a + 2 or deeper.
 */

/**
 * events: [{ code, arg, file, line, column, level, text }], from 1.
 * Returns { lines, own, piece }: the E lines; own[moment] and piece[moment] are
 * the new numbers of the event itself and of what was made after it.
 */
function weave(events) {
  const closed = [];          // event -> the alignments that end after it
  const opened = [];          // event -> [{ code, level }] that begin after it
  const open = (after, code, level) => (opened[after] ??= []).push({ code, level });
  const alignments = [];
  // the ends of rows whose cells were not told, as Xy-pic sets the places of a diagram: they would end a row around them
  const strays = new Set();

  // \section* begins its paragraph before the heading's own group: a \\ of \centering ends the one and not the other
  for (let i = 2; i < events.length; i++) {
    if (events[i].code === 'Y' && /^H\d$/.test(events[i].text) && events[i - 1].code === 'P') [events[i - 1], events[i]] = [events[i], events[i - 1]];
  }

  for (let i = 1; i < events.length; i++) {
    const { code, level } = events[i];
    let top = alignments.at(-1);
    // neither a paragraph nor a formula stands between two rows
    while (top && (level < top.level || ((code === 'P' || code === 'M') && level === top.level))) {
      (closed[i - 1] ??= []).push(top);
      alignments.pop();
      top = alignments.at(-1);
    }
    if (code === 'c') {
      const at = level - 2;
      if (!top || top.level !== at) {
        let before = i - 1;
        while (before > 0 && events[before].level >= at) before--;
        open(before, 'A', at);
        let mark = i - 1;           // rules above the first row
        while (mark > before && events[mark].level > at + 1) mark--;
        top = { level: at, mark, row: false };
        alignments.push(top);
      }
      if (!top.row) open(top.mark, 'R', at);
      open(top.mark, 'C', at);
      top.row = true;
      top.mark = i;
    } else if (top && level <= top.level + 1) {
      top.mark = i;
      if (code === 'r') top.row = false;
    } else if (code === 'r') strays.add(i);
  }

  const lines = [];
  const own = [0];
  const piece = [0];
  const write = (code, e) => lines.push(`E ${lines.length + 1} ${code} ${e.arg} ${e.file} ${e.line} ${code === e.code ? `${e.column ?? 0} ${e.text}` : 0}`.trimEnd());
  const nowhere = { arg: 0, file: 0, line: 0 };
  const order = { A: 0, R: 1, C: 2 };
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e && e.code !== '-' && e.code !== '.' && !strays.has(i)) write(e.code, e);
    own[i] = piece[i] = lines.length;
    for (const _ of closed[i] || []) write('a', e || nowhere);
    const begin = (opened[i] || []).sort((a, b) => a.level - b.level || order[a.code] - order[b.code]);
    for (const b of begin) write(b.code, { ...(e || nowhere), arg: 0 });
    if (begin.length && !closed[i]) piece[i] = lines.length;
  }
  return { lines, own, piece };
}

module.exports = { weave };
