/**
 * Which character of the marked run each character of the finished PDF is.
 *
 * `page`s of the PDF: [{ code, meaning, line }]; of the run: the same with `leader`
 * (index of the group it repeats in, or undefined), `stretch` and `order` (order.js). A code is the glyph number
 * or the slot, a meaning the text it stands for.
 */

/** The same engine, the same document: one after the other. null: not the same. */
function follow(pdf, run) {
  const out = [];
  let from = 0;
  for (let p = 0; p < pdf.length; p++) {
    const b = run[p];
    if (!b) return null;
    let j = 0;
    for (const a of pdf[p]) {
      let c = b[j];
      if (c?.code !== a.code) {
        const last = b[j - 1]?.leader;
        if (last !== undefined && c?.leader !== last) {
          const first = b.findIndex((x) => x.leader === last);
          if (b[first].code === a.code) { j = first; c = b[j]; }
        }
        while (c && c.code !== a.code && c.leader !== undefined) c = b[++j]; // a leader without room for one
        if (c?.code !== a.code) return null;
      }
      out.push(from + j);
      j++;
    }
    while (b[j]?.leader !== undefined) j++;
    if (j < b.length) return null;
    from += b.length;
  }
  return run.length === pdf.length ? out : null;
}

const ANCHORS = [16, 8, 5];
const LONGEST_GAP = 400;
/** Floats and notes move, but not further than this many pages. */
const FAR_PAGES = 4;
/** So many characters that stand once in both are the same ones at any distance: figures set on pages of their own push the text on. */
const ANYWHERE = 60;
const HYPHEN = /^[-\u00ad\u2010]$/;

/** What a stretch says, a ligature in its letters and without the hyphens of its lines; '' when a sign has no meaning. */
const lettersOf = (list, from, to) => {
  let out = '';
  for (let i = from; i < to; i++) { if (list[i].meaning === undefined) return ''; if (!HYPHEN.test(list[i].meaning)) out += list[i].meaning.normalize('NFKC'); }
  return out;
};

/** Two typesets of one document, by what stands in both: -1 where nothing fits. */
function match(pdf, run) {
  const a = pdf.flat();
  const b = run.flat();
  const to = new Int32Array(a.length).fill(-1);
  const used = new Uint8Array(b.length);
  const same = (i, j) => a[i].code === b[j].code || (a[i].meaning !== undefined && a[i].meaning === b[j].meaning);
  const take = (i, j) => { to[i] = j; used[j] = 1; };

  const numbers = feet(pdf, run, to, used);
  // by glyph number; where the two engines number glyphs otherwise, by meaning.
  // Without hyphens: a word divided in one of the two makes no place unique.
  const words = (list) => list.map((_, i) => i).filter((i) => !HYPHEN.test(list[i].meaning));
  const ia = words(a);
  const ib = words(b);
  const pageOf = (pages) => pages.flatMap((page, p) => page.map(() => p));
  const pa = pageOf(pdf);
  const pb = pageOf(run);
  const near = (i, j) => Math.abs(pa[i] / pdf.length - pb[j] / run.length) * pdf.length <= FAR_PAGES;
  for (const token of [(x) => x.code, (x) => x.meaning ?? -x.code - 1]) {
    const ids = new Map();
    const number = (x) => {
      const t = token(x);
      let n = ids.get(t);
      if (n === undefined) ids.set(t, n = ids.size);
      return String.fromCharCode(n & 0xffff);
    };
    const sa = ia.map((i) => number(a[i])).join('');
    const sb = ib.map((j) => number(b[j])).join('');
    for (const k of [...ANCHORS, ANYWHERE]) {
      const once = (s, free) => {
        const seen = new Map();
        let taken = -1;
        for (let end = 0; end < s.length; end++) {
          if (!free(end)) taken = end;
          const i = end - k + 1;
          // not over a page's number: what stands before and behind one need not belong together
          if (i <= taken) continue;
          const key = s.slice(i, i + k);
          seen.set(key, seen.has(key) ? -1 : i);
        }
        return seen;
      };
      const inB = once(sb, (j) => !used[ib[j]]);
      const fits = (i, j) => to[ia[i]] < 0 && !used[ib[j]] && same(ia[i], ib[j]);
      for (const [key, at] of once(sa, (i) => to[ia[i]] < 0)) {
        let i = at;
        let j = inB.get(key) ?? -1;
        if (i < 0 || j < 0 || to[ia[i]] >= 0 || (k < ANYWHERE && !near(ia[i], ib[j]))) continue;
        while (i > 0 && j > 0 && fits(i - 1, j - 1)) { i--; j--; }
        while (i < ia.length && j < ib.length && fits(i, j)) take(ia[i++], ib[j++]);
      }
    }
  }

  // what is left between two places that are known
  for (let i = 0; i < a.length; i++) {
    if (to[i] >= 0) continue;
    let end = i;
    while (end < a.length && to[end] < 0) end++;
    const low = i ? to[i - 1] + 1 : 0;
    const high = end < a.length ? to[end] : b.length;
    if (high > low && high - low <= LONGEST_GAP && end - i <= LONGEST_GAP) {
      const pairs = commonSequence(end - i, high - low, (x, y) => !used[low + y] && same(i + x, low + y));
      for (const [x, y] of pairs) take(i + x, low + y);
      // one sign for ff here, the letters there, as where a line ends between them
      if (!pairs.length && lettersOf(a, i, end) && lettersOf(a, i, end) === lettersOf(b, low, high)) {
        for (let x = i; x < end; x++) if (!HYPHEN.test(a[x].meaning)) to[x] = Math.min(low + x - i, high - 1);
        used.fill(1, low, high);
      }
      // the same letter in another shape, as one letter between known ones
      if (!pairs.length && i && end < a.length && end - i === 1 && high - low === 1 && a[i].meaning === undefined !== (b[low].meaning === undefined)) take(i, low);
    }
    i = end;
  }

  // what was moved has left its place to what had none
  const countAgain = () => { used.fill(0); for (const j of to) if (j >= 0) used[j] = 1; };
  if (ownBeginnings(a, b, to, same)) countAgain();
  headsAgain(pdf, a, to, numbers);
  headsOfNewPages(pdf, a, to);
  tornOff(a, b, to, used);
  if (cutAtPieces(a, b, to, same)) { countAgain(); tornOff(a, b, to, used); }
  rightToLeft(a, b, to);
  repeatLeaders(a, b, to);
  standAlone(pdf, run, to, used);
  return to;
}

/** A paragraph's beginning that another one has is no longer than this. */
const LONGEST_BEGINNING = 40;

/**
 * Two paragraphs that begin alike, "Fig. 4 shows" and "Fig. 5: The gain": what
 * stands before one of them in one typeset and before the other in the second
 * went on over the letters they share. Each gets its own beginning back. Tells
 * whether any did.
 */
function ownBeginnings(a, b, to, same) {
  let hasMoved = false;
  const from = new Map();
  to.forEach((j, i) => { if (j >= 0) from.set(j, i); });
  for (let i = 1; i < a.length; i++) {
    const j = to[i];
    if (j < 1 || to[i - 1] === j - 1 || b[j].moment !== b[j - 1].moment) continue;
    let n = 1;
    while (n <= LONGEST_BEGINNING && n <= i && n <= j && b[j - n].moment === b[j].moment && same(i - n, j - n)) n++;
    n--;
    // the paragraph of the run begins with them
    if (!n || (j - n > 0 && b[j - n - 1].moment === b[j].moment)) continue;
    const held = Array.from({ length: n }, (_, d) => [i - n + d, from.get(j - n + d), to[i - n + d], j - n + d]);
    // who has them now has them behind something else, all in one go, or nobody has them
    const [, first] = held[0];
    if (!held.every(([, h], d) => (first === undefined ? h === undefined : h === first + d))) continue;
    if (first !== undefined && (first <= i && first + n > i - n)) continue;
    hasMoved = true;
    for (const [mine, h, had, own] of held) {
      to[mine] = own;
      from.set(own, mine);
      if (h === undefined) continue;
      const isFree = had >= 0 && from.get(had) === mine && same(h, had);
      to[h] = isFree ? had : -1;
      if (isFree) from.set(had, h);
    }
  }
  return hasMoved;
}

/** The number a page ends with, in `length` characters that are still free: { at, number, length }, or null. */
function footOf(page, from, free, length) {
  const end = from + page.length;
  const text = page.slice(-length).map((c) => c.meaning ?? '?').join('');
  if (page.length < length || !/^\d+$/.test(text)) return null;
  for (let i = end - length; i < end; i++) if (!free(i)) return null;
  return { at: end - length, number: Number(text), length };
}

/**
 * Page numbers at the foot, before anything else takes their digits. One the run
 * does not have, as it has fewer pages, is one all the same when it fits the others.
 * Returns their characters.
 */
function feet(pdf, run, to, used) {
  const starts = (pages) => pages.reduce((all, page) => [...all, all.at(-1) + page.length], [0]);
  const inPdf = starts(pdf);
  const inRun = starts(run);
  const found = [];
  /** Where the page numbers are in the PDF. */
  const numbers = new Set();
  const lengths = [4, 3, 2, 1];
  // page 50 may end in "2024-15": of 1550, 550, 50 and 0 the number is the one that counts the pages as the others do
  const votes = new Map();
  const ahead = (page, length, p) => { const foot = footOf(page, 0, () => true, length); return foot && foot.number - p; };
  pdf.forEach((page, p) => { for (const length of lengths) { const n = ahead(page, length, p); if (n !== null) votes.set(n, (votes.get(n) || 0) + 1); } });
  const [usual] = [...votes].sort((x, y) => y[1] - x[1])[0] || [];
  pdf.forEach((page, p) => {
    const counts = lengths.filter((length) => ahead(page, length, p) === usual);
    for (const length of [...counts, ...lengths]) {
      const foot = footOf(page, inPdf[p], (i) => to[i] < 0, length);
      if (!foot) continue;
      const q = [p, p + 1, p - 1].find((n) => run[n] && footOf(run[n], inRun[n], (j) => !used[j], length)?.number === foot.number);
      if (q === undefined) continue;
      const at = inRun[q + 1] - length;
      for (let d = 0; d < length; d++) { to[foot.at + d] = at + d; used[at + d] = 1; numbers.add(foot.at + d); }
      found[p] = { ...foot, inRun: at };
      break;
    }
  });
  pdf.forEach((page, p) => {
    const near = found[p - 1] || found[p + 1];
    if (found[p] || !near) return;
    const number = near.number + (found[p - 1] ? 1 : -1);
    const foot = footOf(page, inPdf[p], (i) => to[i] < 0, String(number).length);
    if (foot?.number === number) for (let d = 0; d < foot.length; d++) { to[foot.at + d] = near.inRun; numbers.add(foot.at + d); }
  });
  return numbers;
}

/** Pairs of a longest common subsequence of two short stretches. */
function commonSequence(n, m, same) {
  const w = m + 1;
  const best = new Uint16Array((n + 1) * w);
  for (let x = n - 1; x >= 0; x--) {
    for (let y = m - 1; y >= 0; y--) best[x * w + y] = same(x, y) ? best[(x + 1) * w + y + 1] + 1 : Math.max(best[(x + 1) * w + y], best[x * w + y + 1]);
  }
  const out = [];
  for (let x = 0, y = 0; x < n && y < m;) {
    if (same(x, y) && best[x * w + y] === best[(x + 1) * w + y + 1] + 1) out.push([x++, y++]);
    else if (best[(x + 1) * w + y] >= best[x * w + y + 1]) x++;
    else y++;
  }
  return out;
}

/** The head of a table with all its rows is no longer than this. */
const LONGEST_HEAD = 400;
/** And no shorter: the exponent of a table's last cell stands on a line of its own, and there are many like it. */
const SHORTEST_HEAD = 5;

/**
 * The head of a table repeated on a page where only the PDF breaks it: the run
 * goes on from the last page to what stands below. It is the same as the head
 * above, not that of a table of the same kind the run breaks somewhere else.
 */
function headsAgain(pdf, a, to, numbers) {
  let start = 0;
  pdf.forEach((page, p) => {
    const from = start;
    start += page.length;
    if (!p) return;
    const last = new Map();
    for (let k = Math.max(0, from - LONGEST_HEAD); k < from; k++) if (to[k] >= 0 && !numbers.has(k)) last.set(to[k] + 1, k);
    let end = from;
    while (end < start && end - from <= LONGEST_HEAD && !last.has(to[end])) end++;
    if (end === from || end === start || end - from > LONGEST_HEAD) return;
    const farthest = from - pdf.slice(Math.max(0, p - FAR_PAGES), p).reduce((sum, x) => sum + x.length, 0);
    // the page's own head may stand above it
    for (let i = from; i < end; i++) {
      if (i > from && a[i].line === a[i - 1].line) continue;
      // a line that goes on from the one above, as the second of a caption, begins no head
      if (i > from && to[i] >= 0 && to[i] === to[i - 1] + 1) continue;
      const n = end - i;
      if (n < SHORTEST_HEAD) return;
      const isSame = (q) => { for (let d = 0; d < n; d++) if (to[q + d] < 0 || a[q + d].code !== a[i + d].code) return false; return true; };
      let q = from - n;
      while (q >= farthest && !isSame(q)) q--;
      if (q < farthest) continue;
      for (let d = 0; d < n; d++) to[i + d] = to[q + d];
      return;
    }
  });
}

/**
 * The head or foot of a page the run does not have, as it has fewer: it says
 * the same as that of a page beside it, but for its number.
 */
function headsOfNewPages(pdf, a, to) {
  const starts = pdf.reduce((all, page) => { all.push(all.at(-1) + page.length); return all; }, [0]);
  const isDigit = (c) => /^\d$/.test(c.meaning);
  const isSame = (x, y) => x.code === y.code || (isDigit(x) && isDigit(y));
  pdf.forEach((page, p) => {
    for (const isFoot of [false, true]) {
      const at = (q, d) => (isFoot ? starts[q + 1] - 1 - d : starts[q] + d);
      if (page.length < SHORTEST_HEAD || !Array.from({ length: SHORTEST_HEAD }, (_, d) => to[at(p, d)]).some((j) => j < 0)) continue;
      let best = null;
      for (const q of [p - 1, p + 1, p - 2, p + 2]) {
        if (!pdf[q]) continue;
        let n = 0;
        while (n < Math.min(LONGEST_HEAD, page.length, pdf[q].length) && isSame(a[at(p, n)], a[at(q, n)]) && to[at(q, n)] >= 0) n++;
        if (n >= SHORTEST_HEAD && n > (best?.n || 0)) best = { q, n };
      }
      if (!best) continue;
      let lost = 0;
      for (let d = 0; d < best.n; d++) if (to[at(p, d)] < 0) lost++;
      if (lost > best.n / 2) for (let d = 0; d < best.n; d++) to[at(p, d)] = to[at(best.q, d)];
    }
  });
}

const FEW = 40;
const FAR = 12000;

/**
 * A few characters before or after a column's end, with a figure or a note
 * between them and the rest in one of the two: they are the nearest ones of the
 * run that are still free.
 */
function tornOff(a, b, to, used) {
  for (let i = 0; i < a.length; i++) {
    if (to[i] >= 0) continue;
    let end = i;
    while (end < a.length && to[end] < 0) end++;
    const n = end - i - (end - i > 1 && HYPHEN.test(a[end - 1].meaning) ? 1 : 0);
    const fits = (j) => j >= 0 && Array.from({ length: n }, (_, d) => d).every((d) => b[j + d] && !used[j + d]
      && (a[i + d].code === b[j + d].code || (a[i + d].meaning !== undefined && a[i + d].meaning === b[j + d].meaning)));
    if (end - i <= FEW && !(n === 1 && HYPHEN.test(a[i].meaning))) {
      // right behind what stands before them or right before what follows, else anywhere near
      let at = [i ? to[i - 1] + 1 : -1, end < a.length ? to[end] - n : -1].find(fits) ?? -1;
      if (at < 0 && i) {
        let j = to[i - 1] + 1;
        while (j < b.length && used[j] && j < to[i - 1] + FAR) j++;
        if (fits(j)) at = j;
      }
      if (at < 0 && end < a.length) {
        let j = to[end] - 1;
        while (j > 0 && used[j] && j > to[end] - FAR) j--;
        if (fits(j - n + 1)) at = j - n + 1;
      }
      if (at >= 0) for (let d = 0; d < n; d++) { to[i + d] = at + d; used[at + d] = 1; }
    }
    i = end;
  }
}

/**
 * Where two stretches meet on the page, the first may have taken letters that
 * begin the second as well: "Fig. A." of the one caption is that of the other,
 * and their figures stand in another order. A piece of the document begins
 * there, so the letters go to the stretch in which nothing begins between them
 * and the rest. Tells whether any did.
 */
function cutAtPieces(a, b, to, same) {
  const moves = [];
  const begins = (j) => b[j].moment !== b[j - 1]?.moment;
  for (let i = 1; i < to.length; i++) {
    const [last, next] = [to[i - 1], to[i]];
    if (last < 0 || next < 0 || next === last + 1) continue;
    let n = 0;
    while (n < FEW && i - n > 1 && to[i - 1 - n] === last - n && next - 1 - n >= 0 && !begins(next - n) && same(i - 1 - n, next - 1 - n)) {
      n++;
      // or they begin the line the second stands in
      const isLine = a[i].line !== undefined && a[i - n].line === a[i].line && a[i - n - 1].line !== a[i].line;
      if (isLine || begins(last - n + 1)) { moves.push({ from: i - n, at: next - n, n }); break; }
    }
  }
  const free = new Map();
  for (const { from, n } of moves) for (let d = 0; d < n; d++) free.set(to[from + d], true);
  const taken = new Set(to);
  for (const { from, at, n } of moves) {
    const wanted = Array.from({ length: n }, (_, d) => at + d);
    if (wanted.every((j) => !taken.has(j) || free.has(j))) { for (let d = 0; d < n; d++) to[from + d] = at + d; continue; }
    // the same word behind the head of two pages: each has taken the other's
    const [mine, theirs] = [to[from], to.indexOf(at)];
    if (theirs >= 0 && wanted.every((j, d) => to[theirs + d] === j) && to[theirs + n] === mine + n) for (let d = 0; d < n; d++) { to[from + d] = at + d; to[theirs + d] = mine + d; }
  }
  return moves.length > 0;
}

const LEFT_TO_RIGHT = /^[\dA-Za-z.,:/%+-]$/;

/**
 * Stretches from right to left that are broken into lines at other places: each
 * line was turned round by itself, so they are compared in reading order.
 */
function rightToLeft(a, b, to) {
  const back = new Map();
  to.forEach((j, i) => { if (j >= 0) back.set(j, i); });
  for (let j = 0; j < b.length; j++) {
    if (!b[j].stretch) continue;
    let end = j;
    while (end < b.length && b[end].stretch) end++;
    const run = Array.from({ length: end - j }, (_, n) => j + n);
    const known = run.filter((x) => back.has(x)).length;
    const from = back.get(j - 1);
    const until = back.get(end);
    if (known < run.length && from !== undefined && until !== undefined && until > from && until - from <= LONGEST_GAP) {
      const page = readingOrder(a, from + 1, until);
      run.sort((x, y) => b[x].order - b[y].order);
      const pairs = commonSequence(page.length, run.length, (x, y) => a[page[x]].code === b[run[y]].code);
      if (pairs.length > known) {
        for (const i of page) to[i] = -1;
        for (const [x, y] of pairs) to[page[x]] = run[y];
      }
    }
    j = end - 1;
  }
}

/** The numbers of a stretch from right to left, line by line, numbers and Latin words in it as they stand. */
function readingOrder(a, from, until) {
  const out = [];
  for (let i = from; i < until;) {
    let end = i;
    while (end < until && a[end].line === a[i].line) end++;
    for (let k = end - 1; k >= i;) {
      let first = k;
      while (first > i && LEFT_TO_RIGHT.test(a[k].meaning) && LEFT_TO_RIGHT.test(a[first - 1].meaning)) first--;
      for (let n = first; n <= k; n++) out.push(n);
      k = first - 1;
    }
    i = end;
  }
  return out;
}

/** Dots that lead to a page number stand once in the run and often on the page. */
function repeatLeaders(a, b, to) {
  for (let i = 1; i < a.length; i++) {
    const last = to[i - 1];
    if (to[i] >= 0 || last < 0 || b[last].leader === undefined) continue;
    let j = last + 1;
    if (b[j]?.leader !== b[last].leader) { j = last; while (b[j - 1]?.leader === b[last].leader) j--; }
    if (b[j].code === a[i].code || (a[i].meaning !== undefined && a[i].meaning === b[j].meaning)) to[i] = j;
  }
}

/** Page numbers and the like: the same few signs, left over on the same page or the one beside it. */
function standAlone(pdf, run, to, used) {
  const left = [];
  let from = 0;
  run.forEach((page, p) => {
    left[p] = [];
    page.forEach((c, k) => { if (!used[from + k]) left[p].push({ code: c.code, meaning: c.meaning, at: from + k }); });
    from += page.length;
  });
  let i = 0;
  pdf.forEach((page, p) => {
    const end = i + page.length;
    const first = i;
    while (i < end) {
      if (to[i] >= 0) { i++; continue; }
      let e = i;
      while (e < end && to[e] < 0) e++;
      if (HYPHEN.test(page[i - first].meaning)) i++; // the word above ends divided
      if (i === e) continue;
      const want = page.slice(i - first, e - first);
      for (const q of [p, p + 1, p - 1]) {
        const l = left[q] || [];
        const k = l.findIndex((_, s) => s + want.length <= l.length && l[s + want.length - 1].at - l[s].at === want.length - 1
          && want.every((c, d) => c.code === l[s + d].code || (c.meaning !== undefined && c.meaning === l[s + d].meaning)));
        if (k < 0) continue;
        for (let d = 0; d < want.length; d++) to[i + d] = l[k + d].at;
        l.splice(k, want.length);
        break;
      }
      i = e;
    }
  });
}

module.exports = { follow, match };
