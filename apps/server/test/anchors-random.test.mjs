/**
 * Random papers, random comments, random edits: a comment is never placed on
 * other text than the one it was made on, and rarely refused while that text
 * is still there. The papers are made to be hard: a small vocabulary, tables
 * with repeated rows, near-identical paragraphs, figures that differ in one
 * number. Every character has an identity here, which says where the
 * commented text really is; the edits reach a Yjs document the way typing
 * does (exact) or the way a pull does (a comparison of two texts).
 *
 * ANCHOR_RUNS sets the runs per kind, ANCHOR_SEED where the seeds start.
 */
import * as Y from 'yjs';
import { check } from './assert.mjs';
import { charIds, locate, makeAnchor } from '../src/anchors.ts';
import { diffSpans } from '../src/textdiff.ts';

const RUNS = Number(process.env.ANCHOR_RUNS || 400);
const SEED = Number(process.env.ANCHOR_SEED || 1);

const random = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
let rnd = random(7);
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];

// ---- papers ----
const WORDS = 'the of and results method model data we show that this approach is robust under noise samples training error rate each value figure table baseline improves accuracy with respect to previous work however our analysis suggests small effect sizes across all conditions measured in experiment using standard protocol'.split(' ');
for (let i = 0; i < 900; i++) WORDS.push(Array.from({ length: 2 + int(3) }, () => pick([...'bcdfghklmnprstvw']) + pick([...'aeiou'])).join(''));
const word = () => WORDS[Math.floor(WORDS.length ** rnd()) - 1]; // the first ones often, as in any text
const list = (n, f) => Array.from({ length: n }, f);
const sentence = () => { const s = list(5 + int(12), word).join(' '); return `${s[0].toUpperCase()}${s.slice(1)}.`; };
const paragraph = () => list(2 + int(5), sentence).join(rnd() < 0.5 ? ' ' : '\n');
const almost = (p) => { const w = p.split(' '); for (let i = 1 + int(2); i > 0; i--) w[int(w.length)] = pick(['A', 'B', 'D1', 'D2', 'second']); return w.join(' '); };
const table = () => {
  const cols = 2 + int(3);
  const again = `${list(cols, () => int(3)).join(' & ')} \\\\`;
  const rows = list(3 + int(10), () => (rnd() < 0.4 ? again : `${list(cols, () => (int(10) / 10).toFixed(1)).join(' & ')} \\\\`));
  return `\\begin{tabular}{ccc}\n${rows.join('\n')}\n\\end{tabular}`;
};
const figure = () => `\\begin{figure}[ht]\n\\centering\n\\includegraphics[width=\\linewidth]{fig${int(4)}}\n\\caption{${sentence()}}\n\\end{figure}`;
const paper = () => {
  const blocks = [];
  for (let i = 3 + int(10); i > 0; i--) {
    const k = rnd();
    blocks.push(k < 0.45 ? paragraph() : k < 0.6 && blocks.length ? almost(pick(blocks)) : k < 0.75 ? table() : k < 0.88 ? figure() : `\\section{${word()}}`);
  }
  return `${blocks.join('\n\n')}\n`;
};

// ---- edits, on characters that know who they are ----
let ids = 0;
const chars = (s) => [...s].map((c) => ({ c, id: ids++ }));
const textOf = (d) => d.map((x) => x.c).join('');
const put = (d, from, to, s) => [...d.slice(0, from), ...chars(s), ...d.slice(to)];
const spans = (t, sep) => { let i = 0; return t.split(sep).map((b) => { const at = [i, i + b.length]; i += b.length + sep.length; return at; }); };
const block = (t) => pick(spans(t, '\n\n'));
const line = (t) => pick(spans(t, '\n').filter(([a, b]) => b > a)) ?? [0, 0];
/** Each takes the characters, their text and where the commented text is (null: gone). */
const EVERYDAY = {
  type: (d, t) => { const p = int(t.length + 1); return put(d, p, p, ` ${word()} `); },
  addAbove: (d, t) => { const p = t.lastIndexOf('\n', int(t.length)) + 1; return put(d, p, p, `${rnd() < 0.5 ? sentence() : paragraph()}\n`); },
  changeWord: (d, t) => { const m = pick([...t.matchAll(/\w+/g)]); return m ? put(d, m.index, m.index + m[0].length, word()) : d; },
  editBeside: (d, t, q) => {
    if (!q) return d;
    const p = Math.max(0, Math.min(t.length, q.from + int(80) - 40)), n = int(12);
    return p < q.to && p + n > q.from ? d : put(d, p, p + n, rnd() < 0.7 ? word() : '');
  },
  changeItsWord: (d, t, q) => {
    const m = q && pick([...t.slice(q.from, q.to).matchAll(/\w+/g)]);
    if (!m || m[0].length === q.to - q.from) return d;
    const at = q.from + m.index;
    return pick([() => put(d, at, at + m[0].length, word()), () => put(d, at, at, `${word()} `), () => put(d, at, at + m[0].length + 1, '')])();
  },
  deleteLine: (d, t) => { const [a, b] = line(t); return put(d, a, b + 1, ''); },
  rewrap: (d, t) => { const [a, b] = block(t); return t.slice(a, b).includes('&') ? d : d.map((x, i) => (i >= a && i < b && /\s/.test(x.c) ? { c: rnd() < 0.15 ? '\n' : ' ', id: x.id } : x)); },
};
const HARSH = {
  ...EVERYDAY,
  deleteItsLine: (d, t, q) => { if (!q) return d; const e = t.indexOf('\n', q.to); return put(d, t.lastIndexOf('\n', q.from - 1) + 1, e < 0 ? t.length : e + 1, ''); },
  editIt: (d, t, q) => { if (!q) return d; const p = q.from + int(q.to - q.from); return put(d, p, p + 1, 'x'); },
  deleteBlock: (d, t) => { const [a, b] = block(t); return put(d, a, b + 2, ''); },
  copyLine: (d, t) => { const [a, b] = line(t); return put(d, b + 1, b + 1, `${t.slice(a, b)}\n`); },
  copyBlock: (d, t) => { const [a, b] = block(t); const e = rnd() < 0.5 ? b : block(t)[1]; return put(d, e, e, `\n\n${t.slice(a, b)}`); },
  moveBlock: (d, t) => { const [a, b] = block(t); const rest = put(d, a, b, ''); const e = block(textOf(rest))[1]; return [...rest.slice(0, e), ...chars('\n\n'), ...d.slice(a, b), ...rest.slice(e)]; },
  replaceAll: (d, t) => { const w = word(), v = word(); return [...t.matchAll(new RegExp(`\\b${w}\\b`, 'g'))].reverse().reduce((x, m) => put(x, m.index, m.index + w.length, v), d); },
};

// ---- the two ways an edit reaches the document ----
function typed(ytext, a, b) {
  const place = new Map(b.map((x, i) => [x.id, i]));
  let last = -1;
  const kept = new Set();
  a.forEach((x) => { const j = place.get(x.id); if (j > last && b[j].c === x.c) { kept.add(x.id); last = j; } });
  for (let i = a.length - 1; i >= 0; i--) {
    let j = i;
    while (j >= 0 && !kept.has(a[j].id)) j--;
    if (j < i) ytext.delete(j + 1, i - j);
    i = j < i ? j + 1 : i;
  }
  for (let i = 0; i < b.length;) {
    let j = i;
    while (j < b.length && !kept.has(b[j].id)) j++;
    if (j > i) ytext.insert(i, textOf(b.slice(i, j)));
    i = Math.max(j, i + 1);
  }
}
function pulled(ytext, a, b) {
  for (const s of diffSpans(a, b).reverse()) {
    if (s.to > s.from) ytext.delete(s.from, s.to - s.from);
    if (s.insert) ytext.insert(s.from, s.insert);
  }
}
const fresh = (t) => { const y = new Y.Doc().getText('content'); y.insert(0, t); return y; };

/** What was done before 1.29: the stored offsets, else the occurrence nearest them. */
function nearest(text, a) {
  if (text.slice(a.from, a.to) === a.quote) return a;
  let best = -1;
  for (let i = text.indexOf(a.quote); i !== -1; i = text.indexOf(a.quote, i + 1)) if (best === -1 || Math.abs(i - a.from) < Math.abs(best - a.from)) best = i;
  return best === -1 ? { lost: 'gone' } : { from: best, to: best + a.quote.length };
}

function quoted(t) {
  const k = rnd();
  if (k < 0.4) { const m = pick([...t.matchAll(/\w+/g)]); return [m.index, m.index + m[0].length]; }
  if (k < 0.55) return line(t);
  const p = int(t.length - 2);
  return [p, Math.min(t.length, p + (k < 0.7 ? 60 + int(200) : 2 + int(30)))];
}

/** One paper, one comment, a few edits. `way`: typed, pulled, both, or both with the document's history lost at the end. */
function run(seed, edits, way) {
  rnd = random(seed);
  let d = chars(paper());
  let t = textOf(d);
  let ytext = fresh(t);
  const [from, to] = quoted(t);
  const a = { ...makeAnchor(t, from, to), ...charIds(ytext, from, to) };
  let want = d.slice(from, to).map((x) => x.id);
  const truth = () => {
    const p = d.findIndex((x) => x.id === want[0]);
    return p >= 0 && want.every((id, k) => d[p + k]?.id === id) && t.startsWith(a.quote, p) ? { from: p, to: p + want.length } : null;
  };
  const past = [d];
  const names = Object.keys(edits);
  for (let i = 1 + int(7); i > 0; i--) {
    const before = t, was = d;
    const pull = way === 'pulled' || (way !== 'typed' && rnd() < 0.4);
    if (pull && rnd() < 0.1) { d = pick(past); t = textOf(d); } // a revert from History
    else {
      const name = pick(names), q = truth();
      d = edits[name](d, t, q);
      t = textOf(d);
      const n = was.length - d.length;
      if (q && !truth() && name.startsWith('delete') && n > 0) {
        // Beside an identical copy, nobody can say which of the two was deleted: the other one counts.
        let p = 0;
        while (p < d.length && d[p].id === was[p].id) p++;
        const by = [n, -n].find((k) => p + k >= 0 && before.slice(p + k, p + k + n) === before.slice(p, p + n));
        if (by) want = was.slice(q.from + by, q.to + by).map((x) => x.id);
      }
    }
    if (pull) pulled(ytext, before, t); else typed(ytext, was, d);
    if (ytext.toString() !== t) throw new Error(`seed ${seed}: the document is out of step`);
    past.push(d);
  }
  if (way === 'history lost') ytext = fresh(t);
  const q = truth();
  const own = new Set(want);
  /** How much of the commented text, by who its characters are, is at `p`. */
  const share = (p) => d.slice(p.from, p.to).filter((x) => own.has(x.id)).length / want.length;
  const judge = (p) => ('lost' in p ? (q ? 'refused' : 'gone')
    : q ? (p.from === q.from && p.to === q.to ? 'right' : 'wrong')
      // retyped in place, a letter or more of it kept: still its place
      : share(p) > (p.changed ? 0.25 : 0) ? 'right' : 'wrong');
  const now = locate(t, a, () => ytext);
  if (now.changed && t.slice(now.from, now.to) === a.quote) throw new Error(`seed ${seed}: called changed, and it is not`);
  return { now: judge(now), old: judge(nearest(t, a)), changed: !!now.changed, still: !q && share({ from: 0, to: d.length }) > 0.6 };
}

function rates(label, edits, way) {
  const n = { now: {}, old: {} };
  const wrong = [];
  let changed = 0, still = 0;
  for (let s = SEED; s < SEED + RUNS; s++) {
    const r = run(s, edits, way);
    for (const k of ['now', 'old']) n[k][r[k]] = (n[k][r[k]] ?? 0) + 1;
    if (r.now === 'wrong') wrong.push(s);
    if (r.still) { still++; if (r.changed) changed++; }
  }
  const out = Object.fromEntries(['now', 'old'].map((k) => {
    const { wrong: w = 0, right = 0, refused = 0 } = n[k];
    return [k, { wrong: w / RUNS, refused: refused / (right + refused) }];
  }));
  const pct = (x) => `${(100 * x).toFixed(2)} %`;
  console.log(`${label}: wrong ${pct(out.now.wrong)} (before 1.29: ${pct(out.old.wrong)}), refused though there ${pct(out.now.refused)}, followed ${changed} of ${still} that were changed${wrong.length ? `, wrong seeds ${wrong.slice(0, 8).join(' ')}` : ''}`);
  return { ...out, followed: changed / still };
}

for (const [way, refused] of [['typed', 0.04], ['pulled', 0.08], ['typed and pulled', 0.08], ['history lost', 0.3]]) {
  const r = rates(`everyday edits, ${way}`, EVERYDAY, way);
  check(r.now.wrong === 0, `everyday edits, ${way}: never a wrong place`);
  check(r.now.refused < refused, `everyday edits, ${way}: the right one is rarely refused`);
  check(way === 'history lost' ? r.followed === 0 : r.followed > 0.7, `everyday edits, ${way}: a text with words of it changed keeps its comment, where its history is known`);
  check(r.old.wrong > 0.05, 'and the runs are ones the old rule got wrong');
}
// Copies whose original is then deleted or reworked, blocks moved about: a
// pull shows only the outcome, which can read as another story than the true one.
for (const [way, wrong] of [['typed', 0.005], ['pulled', 0.02], ['typed and pulled', 0.02], ['history lost', 0.02]]) {
  const r = rates(`copying, moving and deleting too, ${way}`, HARSH, way);
  check(r.now.wrong <= wrong && r.old.wrong > 10 * r.now.wrong, `copying, moving and deleting too, ${way}: hardly ever a wrong place`);
}
console.log('anchors-random: all assertions passed');
