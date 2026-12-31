/**
 * The numbers of lines the package lineno sets beside the text. Where XeTeX
 * breaks a line elsewhere than the marked run, a number stands between other
 * letters, so they are left out where the two are compared.
 */

/** The text of the event that begins one (marks.tex). */
const LINE_NUMBER = 'line number';

/** Two margins no farther apart than this are the same, in points. */
const NEAR = 1;

/** A number stands no more pages from its place in the run than this. */
const FAR_PAGES = 4;

/** The numbers of lines in the run: [{ from, count, value, page }]. `glyphs`: a list for each page. */
function numbersOfRun(events, glyphs) {
  if (!events.some((e) => e?.code === 'O' && e.text === LINE_NUMBER)) return [];
  const begins = [];                          // of a moment: that of the number it belongs to
  const open = [];
  events.forEach((e, moment) => {
    if (e?.code === 'O') open.push(e.text === LINE_NUMBER ? moment : 0);
    begins[moment] = open.at(-1) || 0;
    if (e?.code === 'o') open.pop();
  });
  const out = [];
  let i = 0;
  glyphs.forEach((list, page) => {
    let last = null;
    for (const g of list) {
      const begin = begins[g.moment];
      if (!begin) last = null;
      else if (last?.begin === begin) { last.count++; last.text += g.meaning; } else out.push(last = { begin, from: i, count: 1, text: `${g.meaning}`, page });
      i++;
    }
  });
  return out.filter(({ text }) => /^\d+$/.test(text)).map(({ text, ...x }) => ({ ...x, value: Number(text) }));
}

/** By how much the numbers go up from one to the next, most of the time. */
function stepOf(numbers) {
  const times = new Map();
  for (let i = 1; i < numbers.length; i++) { const d = numbers[i].value - numbers[i - 1].value; if (d > 0) times.set(d, (times.get(d) || 0) + 1); }
  return [...times].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Those in the PDF: Map character -> the run's character. `digits`: for each
 * page the numbers that stand by themselves, [{ from, count, value, x1, x2,
 * font, size }], `from` counted in the page (record.js). They are the ones in
 * one font that stand at a margin and count on.
 */
function numbersOfPdf(digits, starts, numbers) {
  const out = new Map();
  const step = stepOf(numbers);
  if (!step) return out;
  const fonts = new Map();
  digits.forEach((list, page) => {
    for (const x of list) {
      const key = `${x.size} ${x.font}`;
      if (!fonts.has(key)) fonts.set(key, []);
      fonts.get(key).push({ ...x, page });
    }
  });
  let best = [];
  for (const all of fonts.values()) {
    const margins = ['x1', 'x2'].map((side) => {
      const times = new Map();
      for (const x of all) times.set(Math.round(x[side]), (times.get(Math.round(x[side])) || 0) + 1);
      return (x) => { let n = 0; for (let d = -NEAR; d <= NEAR; d++) n += times.get(Math.round(x[side]) + d) || 0; return n; };
    });
    const few = Math.min(3, numbers.length);
    const beside = all.filter((x) => margins.some((count) => count(x) >= Math.max(few, all.length / 20)));
    const found = beside.filter((x, i) => x.value - beside[i - 1]?.value === step || beside[i + 1]?.value - x.value === step);
    if (found.length > best.length) best = found;
  }
  if (best.length < numbers.length / 2) return out;
  // each page may begin with 1 again
  const places = new Map();
  for (const n of numbers) for (const key of [`${n.value} ${n.page}`, `${n.value}`]) if (!places.has(key)) places.set(key, n);
  for (const x of best) {
    let near;
    for (let d = 0; d <= FAR_PAGES && !near; d++) near = places.get(`${x.value} ${x.page - d}`) || places.get(`${x.value} ${x.page + d}`);
    near ||= places.get(`${x.value}`) || numbers.at(-1);
    for (let d = 0; d < x.count; d++) out.set(starts[x.page] + x.from + d, near.from + Math.min(d, near.count - 1));
  }
  return out;
}

module.exports = { numbersOfRun, numbersOfPdf };
