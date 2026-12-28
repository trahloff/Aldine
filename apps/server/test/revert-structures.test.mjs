/**
 * Reverts of real LaTeX structures someone has edited since, as random cases:
 * tables, lists, formulas, comments, labels, macros and moved words. What is
 * checked is worked out here from a model of the text, not from the code
 * under test. REVERT_CASES sets how many, REVERT_SEED where to begin.
 */
import { check } from './assert.mjs';

const { planRevert } = await import('../src/revertPlan.ts');
const CASES = Number(process.env.REVERT_CASES || 400);
let seed = 0;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n); };
const pick = (list) => list[rnd(list.length)];

/** `changes`: what each assistant commit found and left, oldest first; what people did stands between them. */
export async function revertSteps(changes, now) {
  const blob = (text) => ({ mode: '100644', oid: text });
  const plan = await planRevert({
    head: new Map([['main.tex', blob(now)]]), found: new Map([['main.tex', blob(changes[0][0])]]),
    commits: changes.map(([before, after], i) => ({ hash: `c${i}`, changes: [{ key: `c${i}`, from: 'main.tex', to: 'main.tex', before: blob(before), after: blob(after) }] })).reverse(),
    textOf: async (b) => b.text ?? b.oid, renamedSince: async () => new Map(), whole: () => false,
  });
  const d = plan.files.get('main.tex');
  return { text: d ? d.text ?? d.oid : now, left: plan.left };
}
export const revertText = (before, after, now) => revertSteps([[before, after]], now);

// ---- the model: blocks of tokens, each token with an identity that edits keep ----
let ids = 0;
const SMALL = ['the', 'of', 'and', 'in', 'with'];
const tok = (s) => ({ id: ++ids, s });
let small = true;
const word = () => tok(!small || rnd(4) ? `w${++ids}` : pick(SMALL));
const words = (n) => Array.from({ length: n }, word);
const sentence = (n) => [tok(`W${++ids}`), ...words(n), tok(`w${++ids}.`)];
const cell = () => [tok(`${1000 + ++ids}`)];
const block = (kind, more) => ({ id: ++ids, kind, ...more });
const para = (n = 1 + rnd(3)) => block('para', { toks: Array.from({ length: n }, () => sentence(2 + rnd(6))).flat() });
const table = () => { const cols = 2 + rnd(2); return block('table', { cols, rows: Array.from({ length: 2 + rnd(3) }, () => Array.from({ length: cols }, cell)), label: null }); };
const list = (deep = rnd(3) === 0) => block('list', { items: Array.from({ length: 2 + rnd(2) }, () => ({ toks: sentence(1 + rnd(4)), sub: null })), deep });
const math = (kind) => block(kind, { lines: Array.from({ length: kind === 'align' ? 2 : 1 }, cell), label: null });
const comment = () => block('comment', { toks: Array.from({ length: 3 }, () => tok(`c${++ids}`)) });

const join = (toks) => toks.map((t) => t.s).join(' ').replace(/ GLUE/g, '');
const render = (doc) => `\\documentclass{article}\n${doc.macros.map((m) => `\\newcommand{\\${m}}{text}\n`).join('')}\\begin{document}\n${doc.blocks.map((b) => {
  const label = b.label ? `\\label{${b.label}}` : '';
  switch (b.kind) {
    case 'para': return `${join(b.toks)}${b.note ? ` % ${join(b.note)}` : ''}\n`;
    case 'comment': return `% ${join(b.toks)}\n`;
    case 'table': return `\\begin{tabular}{${'l'.repeat(b.cols)}}\n${b.rows.map((r) => `${r.map(join).join(' & ')} \\\\\n`).join('')}\\end{tabular}\n`;
    case 'list': return `\\begin{itemize}\n${b.items.map((i) => `\\item ${join(i.toks)}\n${i.sub ? `\\begin{enumerate}\n\\item ${join(i.sub)}\n\\end{enumerate}\n` : ''}`).join('')}\\end{itemize}\n`;
    case 'display': return `\\[ x = ${b.lines.map(join).join(' + ')} \\]\n`;
    case 'equation': return `\\begin{equation}${label}\n${b.lines.map((l) => `x = ${join(l)}`).join(' + ')}\n\\end{equation}\n`;
    case 'align': return `\\begin{align}${label}\n${b.lines.map((l) => `x &= ${join(l)}`).join(' \\\\\n')}\n\\end{align}\n`;
  }
}).join('\n')}\\end{document}\n`;
const start = () => {
  const blocks = [para()];
  for (let i = 0; i < 2 + rnd(4); i++) blocks.push(pick([para, para, para, table, list, comment, () => math('display'), () => math('equation'), () => math('align')])());
  blocks.push(para());
  const doc = { macros: rnd(3) ? [] : [`mac${'abcdef'[rnd(6)]}`], blocks };
  for (const b of blocks) if ((b.kind === 'equation' || b.kind === 'align') && rnd(2)) { b.label = `eq:${++ids}`; blocks[0].toks.push(tok(`\\ref{${b.label}}`)); }
  // each at most once, so that where it went can be told
  for (const s of ['not', 'only', 'every', 'must']) if (!rnd(3)) { const p = pick(blocks.filter((b) => b.kind === 'para')); p.toks.splice(rnd(p.toks.length), 0, tok(s)); }
  return doc;
};
const copy = (d) => structuredClone(d);
const of = (doc, ...kinds) => doc.blocks.filter((b) => kinds.includes(b.kind));
const at = (list) => rnd(list.length + 1);

const TELLING = /^(?:not|only|every|must)$/;
const ends = (p) => p.toks.flatMap((t, i) => (t.s.endsWith('.') ? [i] : []));
/** Cuts a sentence out of a paragraph that has another. */
const takeSentence = (p, k = rnd(9)) => { const e = ends(p); if (e.length < 2) return null; const i = k % e.length, from = i ? e[i - 1] + 1 : 0; return p.toks.splice(from, e[i] + 1 - from); };
const putSentence = (p, toks) => { const e = [-1, ...ends(p)]; p.toks.splice(pick(e) + 1, 0, ...toks); };

/** What an assistant does. Each returns false where it does not apply. */
const ASSISTANT = {
  moveSentence(d) { const p = pick(of(d, 'para')), got = takeSentence(p); if (!got) return false; const q = rnd(2) ? p : pick(of(d, 'para')); for (const t of got) t.moved = true; putSentence(q, got); },
  moveNegation(d) { const p = pick(of(d, 'para').filter((b) => b.toks.some((t) => TELLING.test(t.s)))); if (!p) return false; const [t] = p.toks.splice(p.toks.findIndex((x) => TELLING.test(x.s)), 1); t.moved = true; p.toks.splice(at(p.toks), 0, t); },
  replace(d) { const p = pick(of(d, 'para')), i = rnd(p.toks.length); p.toks.splice(i, 1 + rnd(2), ...words(1 + rnd(3))); },
  add(d) { const p = pick(of(d, 'para')); p.toks.splice(at(p.toks), 0, ...(rnd(2) ? words(1 + rnd(3)) : sentence(3))); },
  cut(d) { const p = pick(of(d, 'para')); if (p.toks.length < 5) return false; p.toks.splice(rnd(p.toks.length - 3), 1 + rnd(3)); },
  moveWords(d) { const p = pick(of(d, 'para')), q = pick(of(d, 'para')); if (p.toks.length < 6) return false; const got = p.toks.splice(rnd(p.toks.length - 3), 1 + rnd(3)); for (const t of got) t.moved = true; q.toks.splice(at(q.toks), 0, ...got); },
  moveBelowNew(d) { const p = pick(of(d, 'para')), i = d.blocks.indexOf(p); d.blocks.splice(i, 1); d.blocks.splice(at(d.blocks), 0, para(3), p); },
  moveBlock(d) { const [b] = d.blocks.splice(rnd(d.blocks.length), 1); d.blocks.splice(at(d.blocks), 0, b); },
  addBlock(d) { d.blocks.splice(at(d.blocks), 0, pick([para, table, list, comment, () => math('display'), () => math('align')])()); },
  dropBlock(d) { if (d.blocks.length < 4) return false; const i = rnd(d.blocks.length); if (d.blocks[i].label || i === 0) return false; d.blocks.splice(i, 1); },
  column(d) { const t = pick(of(d, 'table')); if (!t) return false; const c = rnd(t.cols + 1); t.cols++; for (const r of t.rows) r.splice(c, 0, cell()); },
  row(d) { const t = pick(of(d, 'table')); if (!t) return false; t.rows.splice(at(t.rows), 0, Array.from({ length: t.cols }, cell)); },
  toList(d) { const p = pick(of(d, 'para')); if (p === d.blocks[0]) return false; const items = []; let toks = []; for (const t of p.toks) { toks.push(t); if (t.s.endsWith('.')) { items.push({ toks, sub: null }); toks = []; } } if (toks.length || !items.length) return false; Object.assign(p, { kind: 'list', items }); delete p.toks; },
  nest(d) { const l = pick(of(d, 'list')); if (!l) return false; pick(l.items).sub = sentence(2); },
  item(d) { const l = pick(of(d, 'list')); if (!l) return false; l.items.splice(at(l.items), 0, { toks: sentence(2), sub: null }); },
  toAlign(d) { const e = pick(of(d, 'equation')); if (!e) return false; e.kind = 'align'; },
  note(d) { const p = pick(of(d, 'para')); if (p.note) return false; p.note = [tok(`c${++ids}`)]; },
  percent(d) { const p = pick(of(d, 'para')); p.toks.splice(at(p.toks), 0, tok(`by ${1000 + ++ids}`)); },
  bold(d) { const p = pick(of(d, 'para')), i = rnd(p.toks.length); p.toks[i].s = `\\textbf{${p.toks[i].s}}`; },
  label(d) { const e = pick(of(d, 'equation', 'align').filter((b) => b.label)); if (!e) return false; const was = e.label; e.label = `eq:${++ids}`; for (const p of of(d, 'para')) for (const t of p.toks) t.s = t.s.replace(`{${was}}`, `{${e.label}}`); },
  newLabel(d) { const e = pick(of(d, 'equation', 'align').filter((b) => !b.label)); if (!e) return false; e.label = `eq:${++ids}`; const p = pick(of(d, 'para')); p.toks.splice(at(p.toks), 0, tok(`\\ref{${e.label}}`)); },
  macro(d) { const m = `new${'abcdef'[rnd(6)]}`; if (d.macros.includes(m)) return false; d.macros.push(m); const p = pick(of(d, 'para')); p.toks.splice(at(p.toks), 0, tok(`\\${m}{}`)); },
};

/** What a person does since: the same edit made to every model that has its place. `typed` collects their words. */
const spot = (d) => d.blocks.flatMap((b) => [...(b.toks ? [b.toks] : []), ...(b.note ? [b.note] : []), ...(b.rows ? b.rows.flat() : []), ...(b.items ? b.items.flatMap((i) => (i.sub ? [i.toks, i.sub] : [i.toks])) : []), ...(b.lines ?? [])]);
const inComment = (d, toks) => d.blocks.some((b) => b.note === toks || (b.kind === 'comment' && b.toks === toks));
/** Words typed beside moved ones stay where they are; the model would carry them along. */
const onToken = (id, edit) => { let moved = false; return (d) => { for (const toks of spot(d)) { const i = toks.findIndex((t) => t.id === id); if (i >= 0) { moved ||= !!toks[i].moved; edit(toks, i); return !moved; } } return false; }; };
const once = (edit) => { let made = false; return () => { if (!made) { made = true; edit(); return true; } return false; }; };
const PERSON = {
  type(d, mine) { const toks = pick(spot(d)), t = pick(toks); const n = Array.from({ length: 1 + rnd(3) }, () => tok(mine(inComment(d, toks)))); return onToken(t.id, (l, i) => l.splice(i + 1, 0, ...n)); },
  typeInProse(d, mine) { const t = pick(pick(of(d, 'para')).toks); const n = [tok(mine())]; return onToken(t.id, (l, i) => l.splice(i + 1, 0, ...n)); },
  change(d, mine) { const toks = pick(spot(d)), t = pick(toks), s = mine(inComment(d, toks)); return onToken(t.id, (l, i) => { l[i].s = s + (l[i].s.endsWith('.') ? '.' : ''); }); },
  glue(d, mine) { const toks = pick(pick(of(d, 'para')) ? of(d, 'para').map((p) => p.toks) : spot(d)), t = pick(toks), n = tok(`GLUE\\% ${mine()}`); return onToken(t.id, (l, i) => l.splice(i + 1, 0, n)); },
  formula(d, mine) { const t = pick(pick(of(d, 'para')).toks), n = tok(`$x + ${mine()}$`); return onToken(t.id, (l, i) => l.splice(i + 1, 0, n)); },
  refer(d, mine) { const e = pick(d.blocks.filter((b) => b.label)); if (!e) return null; const t = pick(pick(of(d, 'para')).toks), n = [tok(mine()), tok(`\\ref{${e.label}}`)]; return onToken(t.id, (l, i) => l.splice(i + 1, 0, ...n)); },
  use(d, mine) { const m = pick(d.macros); if (!m) return null; const t = pick(pick(of(d, 'para')).toks), n = [tok(mine()), tok(`\\${m}{}`)]; return onToken(t.id, (l, i) => l.splice(i + 1, 0, ...n)); },
  row(d, mine) { const t = pick(of(d, 'table')); if (!t) return null; const i = at(t.rows), r = Array.from({ length: t.cols }, () => [tok(mine())]); return (m) => { const b = m.blocks.find((x) => x.id === t.id); if (!b || b.cols !== t.cols || b.rows.length !== t.rows.length) return false; b.rows.splice(i, 0, structuredClone(r)); return true; }; },
  item(d, mine) { const l = pick(of(d, 'list')); if (!l) return null; const i = at(l.items), n = { toks: [tok(mine())], sub: null }; return (m) => { const b = m.blocks.find((x) => x.id === l.id); if (b?.items?.length !== l.items.length) return false; b.items.splice(i, 0, structuredClone(n)); return true; }; },
  line(d, mine) { const e = pick(of(d, 'align')); if (!e) return null; const n = [tok(mine())]; return (m) => { const b = m.blocks.find((x) => x.id === e.id); if (b?.kind !== 'align') return false; b.lines.push(structuredClone(n)); return true; }; },
  // What follows has no one right answer in full: the edit is made to today's text only.
  cut(d) { const p = pick(of(d, 'para')); if (p.toks.length < 5) return null; const i = rnd(p.toks.length - 3), n = 1 + rnd(3); return once(() => p.toks.splice(i, n)); },
  moveSentence(d, mine) { const p = pick(of(d, 'para')), q = pick(of(d, 'para')); if (ends(p).length < 2) return null; return once(() => { const got = takeSentence(p); if (rnd(2)) got[0].s = mine(); putSentence(q, got); }); },
  moveMoved(d, mine) { const p = of(d, 'para').find((b) => b.toks.filter((t) => t.moved).length > 3); if (!p || of(d, 'para').length < 2) return null; return once(() => { const got = p.toks.filter((t) => t.moved); p.toks = p.toks.filter((t) => !t.moved); if (rnd(2)) got[0].s = mine(); putSentence(pick(of(d, 'para').filter((b) => b !== p)), got); }); },
  cutMoved(d) { const p = of(d, 'para').find((b) => b.toks.some((t) => t.moved) && b.toks.some((t) => !t.moved)); return p ? once(() => { p.toks = p.toks.filter((t) => !t.moved); }) : null; },
  moveBlock(d, mine) { const i = 1 + rnd(d.blocks.length - 1), b = d.blocks[i]; return once(() => { d.blocks.splice(i, 1); if (b.rows && rnd(2)) b.rows[0][0] = [tok(mine())]; d.blocks.splice(1 + rnd(d.blocks.length), 0, b); }); },
  writeAgain(d, mine, before) { const have = count(render(d)), b = pick(before.blocks.filter((x) => x.toks && x.kind === 'para' && x.toks.length > 3 && x.toks.every((t) => !/^\\|w\d|W\d/.test(t.s) || !have.has(t.s.replace(/\W/g, ''))))); if (!b) return null; const toks = structuredClone(b.toks); toks[1].s = mine(); return once(() => d.blocks.splice(at(d.blocks), 0, block('para', { toks }))); },
  paragraph(d, mine) { const i = at(d.blocks), prev = d.blocks[i - 1]?.id, next = d.blocks[i]?.id, n = block('para', { toks: [tok(mine()), tok(mine())] }); return (m) => { const k = prev ? m.blocks.findIndex((b) => b.id === prev) + 1 : 0; if ((prev && !k) || m.blocks[k]?.id !== next) return false; m.blocks.splice(k, 0, structuredClone(n)); return true; }; },
};

// ---- what must hold of any result ----
const count = (s) => { const m = new Map(); for (const w of s.match(/\b(?:[wWc]\d+|\d{4,}|MINE\w+|not|only|every|must)\b/g) ?? []) m.set(w, (m.get(w) ?? 0) + 1); return m; };
function problems(text) {
  const out = [];
  const shown = text.replace(/(?<!\\)%.*/g, '');
  if (/\bc\d+\b|\bMINEc/.test(shown)) out.push('comment text is printed');
  const open = [];
  for (const m of shown.matchAll(/\\(begin|end)\{(\w+)\}|(\\\[)|(\\\])/g)) {
    if (m[1] === 'begin' || m[3]) open.push(m[2] ?? '[');
    else if (open.pop() !== (m[2] ?? '[')) out.push('environments do not match');
  }
  if (open.length) out.push('an environment is not closed');
  if ((shown.match(/\{/g) ?? []).length !== (shown.match(/\}/g) ?? []).length || (shown.match(/\$/g) ?? []).length % 2) out.push('braces or dollars do not match');
  for (const m of shown.matchAll(/\\begin\{tabular\}\{(l+)\}([^]*?)\\end\{tabular\}/g)) for (const row of m[2].split('\\\\').filter((r) => r.trim())) if (row.split('&').length !== m[1].length) out.push(`a row has ${row.split('&').length} cells for ${m[1].length} columns`);
  if (/&/.test(shown.replace(/\\begin\{(tabular|align)\}[^]*?\\end\{\1\}/g, ''))) out.push('& outside a table or align');
  if (/\\item\s*(?:\\item|\\end)/.test(shown)) out.push('an empty item');
  const depth = shown.split(/(\\begin\{(?:itemize|enumerate)\}|\\end\{(?:itemize|enumerate)\})/);
  let d = 0;
  for (const s of depth) { if (/^\\begin/.test(s)) d++; else if (/^\\end\{(i|enu)/.test(s)) d--; else if (!d && /\\item/.test(s)) out.push('an item outside a list'); }
  for (const m of shown.matchAll(/\\ref\{([^}]*)\}/g)) if (!shown.includes(`\\label{${m[1]}}`)) out.push(`\\ref{${m[1]}} has no label`);
  for (const m of shown.matchAll(/\\((?:mac|new)[a-f])\{\}/g)) if (!shown.includes(`\\newcommand{\\${m[1]}}`)) out.push(`\\${m[1]} is not defined`);
  return out;
}
const bag = (s) => new Set((s.match(/\w+/g) ?? []).map((w) => w.toLowerCase()));
const parted = (text) => text.split(/(?<=[.])\s|\n/).map(bag);
/** Whether a sentence with the word in it was written again so differently that it is a new one. */
const anew = (word, before, now) => { const w = word.toLowerCase(), of = (t) => parted(t).filter((x) => x.has(w)); return of(before).every((b) => of(now).every((n) => { const both = [...b].filter((x) => n.has(x)).length; return both * 2 < 0.7 * (b.size + n.size); })); };
/** Whether no two sentences with the word are alike: it is the whole sentence that must not stand twice. */
const apart = (word, text) => { const w = word.toLowerCase(), of = parted(text).filter((x) => x.has(w)); return of.every((a, i) => of.slice(i + 1).every((b) => [...a].filter((x) => b.has(x)).length * 2 < 0.75 * (a.size + b.size))); };
/** Line by line: the words in order, then what was typed there. The same small word twice in a row, or moved words beside typed ones, leave more than one right order. */
const flat = (s) => s.split('\n').filter((l) => l.trim()).map((l) => [l.replace(/\bMINE\w+[.]?|\b(?:the|of|and|in|with)\b/g, '').replace(/\s+/g, ' ').trim(), (l.match(/\bMINE\w+/g) ?? []).sort().join(' ')].join(' | ')).join('\n');
/** The exact text, where only one order is right. */
const exact = (s) => s.replace(/\s+/g, ' ').trim();

const tally = { full: 0, partial: 0, none: 0 }, plain = { all: 0, full: 0 };
const PLAIN = ['replace', 'add', 'cut'];
const first = Number(process.env.REVERT_SEED || 1);
let failed = 0;
for (let t = first; t < first + CASES; t++) {
  seed = Math.imul(t, 7919);
  ids = 0;
  small = t % 3 > 0;
  const before = start(), after = copy(before), did = [];
  const prose = t % 4 === 0;
  for (let i = 0, n = 1 + rnd(3), tries = 0; i < n && tries < 40; tries++) { const name = pick(prose ? PLAIN : Object.keys(ASSISTANT)); if (ASSISTANT[name](after) !== false) { did.push(name); i++; } }
  const now = copy(after), wanted = copy(before);
  let typed = 0, placed = true;
  for (let i = 0, n = 1 + rnd(3), tries = 0; i < n && tries < 40; tries++) {
    const name = pick(prose ? ['typeInProse'] : Object.keys(PERSON));
    const edit = PERSON[name](now, (hidden) => `MINE${hidden ? 'c' : ''}${++typed}`, before);
    if (!edit) continue;
    edit(now);
    if (!edit(wanted)) placed = false;
    did.push(name);
    i++;
  }
  const [B, A, N, W] = [before, after, now, wanted].map(render);
  if (A === B || N === A || problems(N).length) continue; // the person's own text must be sound to begin with
  const got = await revertText(B, A, N);
  const bad = problems(got.text);
  const [cb, ca, cn, cg] = [B, A, N, got.text].map(count);
  for (const [w, n] of cn) if (w.startsWith('MINE') && cg.get(w) !== n) bad.push(`${w} was typed ${n} times and is there ${cg.get(w) ?? 0} times`);
  for (const w of cb.keys()) {
    const n = cg.get(w) ?? 0;
    if (n > Math.max(1, cn.get(w) ?? 0) && !(did.includes('writeAgain') && (anew(w, B, N) || apart(w, got.text)))) bad.push(`${w} stands twice`);
    if (!n && cn.has(w)) bad.push(`${w} is lost`);
    if (n && ca.has(w) && !cn.has(w)) bad.push(`${w} was taken out and is back`);
    if (!n && !got.left.length && !ca.has(w)) bad.push(`${w} did not come back`);
  }
  for (const s of ['not', 'only', 'every', 'must']) if (cb.has(s) && !cg.has(s) && cn.has(s)) bad.push(`"${s}" is gone`);
  if (!got.left.length) for (const w of cg.keys()) if (!cb.has(w) && !w.startsWith('MINE') && !anew(w, A, got.text)) bad.push(`${w} is still there and not named`);
  // a paragraph typed between two that change places may stand beside either
  const between = did.includes('paragraph') && did.some((x) => /^move(?:Block|BelowNew)$/.test(x));
  if (!got.left.length && placed && !between && (flat(got.text) !== flat(W) || (!did.some((x) => /^move(?:Words|Sentence|Negation)$/.test(x)) && !/\b(the|of|and|in|with)\b/.test(W) && exact(got.text) !== exact(W)))) bad.push('not the text before with what was typed since');
  if (bad.length) {
    if (failed++ < 5) console.error(`case ${t} (${did.join(', ')}): ${bad.join('; ')}\n--- before\n${B}--- after\n${A}--- now\n${N}--- got ${JSON.stringify(got.left)}\n${got.text}`);
    continue;
  }
  tally[!got.left.length ? 'full' : got.text === N ? 'none' : 'partial']++;
  if (prose) { plain.all++; if (!got.left.length) plain.full++; }
}

// ---- several assistant commits with people's edits between them ----
/** Whether what is said about a place is so, from the texts alone. `out`: words people took out. */
function untrue(l, others, { B, N, afters, states, got, out }) {
  const words = [...count(`${l.text} ${l.back}`).keys()], now = count(N);
  const line = got.split('\n')[l.line - 1] ?? '';
  switch (l.why) {
    // of what has several lines only the first is shown
    case 'edited': case 'near': {
      // paragraph by paragraph, as TeX has them, with the ones beside it: a place may have several
      const paras = (x) => x.split('\n\n').map((y) => y.trim());
      const at = got.split('\n').slice(0, l.line - 1).map((y) => `${y}\n`).join('').split('\n\n').length - 1;
      const around = `\n\n${paras(got).slice(Math.max(0, at - 1), at + 6).join('\n\n')}\n\n`;
      return !/^[\\%]/.test(l.text) && !/^\\/.test(l.back) && afters.every((a) => `\n\n${paras(a).join('\n\n')}\n\n`.includes(around)) ? 'nobody edited it' : '';
    }
    case 'moved': return !l.text ? 'nothing stands there' : B.split('\n').includes(l.text) ? 'it stood there before' : '';
    // a place may have several paragraphs, of which the first line is shown
    case 'not-back': {
      const more = l.back + states.flatMap((x) => l.back.split(' … ').flatMap((piece) => { const at = x.indexOf(piece); return at < 0 ? [] : [x.slice(at).split('\n\n').slice(0, 4).join('\n')]; })).join('\n');
      return [...count(more).keys()].some((w) => now.has(w) || out.has(w) || afters.some((a) => count(a).has(w))) || /^[\\%]|\\label/.test(l.back) || !words.length ? '' : 'nobody moved it, took it out or wrote it again';
    }
    case 'together': return others.length || (l.text && l.back) ? '' : 'nothing else stays';
    case 'needed': return /\\/.test(`${l.text}${l.back}`) ? '' : 'nothing could need it';
  }
  return `an unknown reason ${l.why}`;
}
const steps = { all: 0, full: 0, plain: 0, plainFull: 0, between: 0 };
for (let t = first; t < first + CASES; t++) {
  seed = Math.imul(t, 104729);
  ids = 0;
  small = t % 3 > 0;
  const prose = t % 2 === 0, base = start(), now = copy(base), wanted = copy(base), did = [], changes = [], out = new Set(), again = new Set(), between = new Set();
  let typed = 0, placed = true, sound = true;
  for (let round = 0, rounds = 2 + rnd(2); round < rounds; round++) {
    const found = render(now);
    for (let i = 0, tries = 0; i < 1 + rnd(2) && tries < 40; tries++) { const name = pick(prose ? PLAIN : Object.keys(ASSISTANT)); if (of(now, 'para').length && ASSISTANT[name](now) !== false) { did.push(name); i++; } }
    const after = render(now);
    if (after !== found) changes.push([found, after]);
    for (let i = 0, tries = 0; i < 1 + rnd(2) && tries < 40; tries++) {
      if (!of(now, 'para').length) break;
      const name = pick(prose ? ['typeInProse', 'sentence'] : [...Object.keys(PERSON), 'sentence']);
      const mine = (hidden) => `MINE${hidden ? 'c' : ''}${++typed}`;
      let edit;
      if (name === 'sentence') { const p = pick(of(now, 'para')), e = ends(p); if (!e.length) continue; const toks = [tok(mine()), ...Array.from({ length: 3 + rnd(4) }, () => tok(mine())), tok(`${mine()}.`)]; edit = onToken(p.toks[pick(e)].id, (l, k) => l.splice(k + 1, 0, ...structuredClone(toks))); }
      else edit = PERSON[name](now, mine, base);
      if (!edit) continue;
      const had = count(render(now));
      edit(now);
      const has = count(render(now));
      for (const w of had.keys()) if (!has.has(w)) out.add(w);
      for (const w of has.keys()) { if (!had.has(w)) { out.delete(w); if (name === 'writeAgain') again.add(w); } if (round < rounds - 1 && w.startsWith('MINE')) between.add(w); }
      if (!edit(wanted)) placed = false;
      did.push(name);
      i++;
    }
    if (problems(render(now)).length) sound = false;
  }
  const [B, N, W] = [base, now, wanted].map(render);
  if (!changes.length || !sound || N === changes.at(-1)[1]) continue;
  const got = await revertSteps(changes, N);
  const bad = problems(got.text), [cb, cn, cg] = [B, N, got.text].map(count), named = got.left.map((l) => `${l.text} ${l.back}`).join(' ');
  for (const w of new Set([...between, ...cn.keys()])) {
    if (!w.startsWith('MINE')) continue;
    const n = cg.get(w) ?? 0;
    if (cn.has(w) ? n !== cn.get(w) : n > 1 || (out.has(w) && n)) bad.push(`${w} was typed and is there ${n} times`);
    if (!n && !out.has(w) && !got.left.length) bad.push(`${w} was typed between two commits and is neither back nor named`);
    if (!n && !out.has(w) && prose && !named.includes(w)) bad.push(`${w} is not back, and no place names it: ${named}`);
  }
  for (const w of cb.keys()) {
    const n = cg.get(w) ?? 0;
    if (n > Math.max(1, cn.get(w) ?? 0) && !(did.includes('writeAgain') && (apart(w, got.text) || [B, ...changes.flat()].some((x) => count(x).has(w) && anew(w, x, N))))) bad.push(`${w} stands twice`);
    if (!n && cn.has(w)) bad.push(`${w} is lost`);
    if (n && out.has(w) && !cn.has(w) && !again.has(w)) bad.push(`${w} was taken out and is back`);
    if (!n && !got.left.length && !out.has(w)) bad.push(`${w} did not come back`);
  }
  if (!got.left.length) for (const w of cg.keys()) if (!cb.has(w) && !w.startsWith('MINE') && !changes.every(([, a]) => anew(w, a, got.text))) bad.push(`${w} is still there and not named`);
  if (prose && placed && !got.left.length && flat(got.text) !== flat(W)) bad.push('not the text before with what was typed since');
  for (const l of got.left) { const no = untrue(l, got.left.filter((x) => x !== l), { B, N, afters: changes.map((c) => c[1]), states: changes.flat(), got: got.text, out }); if (no) bad.push(`${JSON.stringify(l)}: ${no}`); }
  if (bad.length) {
    if (failed++ < 5) console.error(`case ${t} in steps (${did.join(', ')}): ${bad.join('; ')}\n--- before\n${B}--- after\n${changes.map((c) => c[1]).join('--- then\n')}--- now\n${N}--- got ${JSON.stringify(got.left)}\n${got.text}`);
    continue;
  }
  steps.all++;
  if (between.size) steps.between++;
  if (!got.left.length) steps.full++;
  if (prose) { steps.plain++; if (!got.left.length) steps.plainFull++; }
}

// ---- terms a paper repeats: that people use them as well holds nothing back ----
const TERMS = ['glass fibre', 'rotor blade', '90 m high', 'wind farm', 'pitch angle', 'load case'], NEW = ['composite material', 'wing', '95 metres tall', 'turbine site', 'setting', 'scenario'];
const FILL = ['shows', 'carries', 'keeps', 'meets', 'near', 'under', 'along', 'heavy', 'early', 'local', 'strong', 'second'];
let terms = 0;
for (let t = first; t < first + CASES; t++) {
  seed = Math.imul(t, 15485863);
  const phrase = () => `${pick(['Every', 'This', 'One', 'Our'])} ${pick(TERMS)} ${pick(FILL)} ${pick(FILL)} ${pick(TERMS)} ${pick(FILL)} ${1000 + rnd(9000)}.`;
  const rows = Array.from({ length: 5 }, () => [phrase(), phrase(), phrase()]), wanted = structuredClone(rows), now = structuredClone(rows);
  const text = (r) => `\\begin{document}\n${r.map((s) => s.join(' ')).join('\n\n')}\n\\end{document}\n`, B = text(rows), changes = [];
  for (let round = 0; round < 1 + rnd(3); round++) {
    const found = text(now), p = rnd(5), s = rnd(3), k = TERMS.findIndex((x) => now[p][s].includes(x));
    if (k >= 0) now[p][s] = now[p][s].replace(TERMS[k], NEW[k]);
    if (text(now) !== found) changes.push([found, text(now)]);
    const q = rnd(5), said = `They had seen ${pick(TERMS)} dust ${pick(FILL)} the ${pick(TERMS)} in ${1000 + rnd(9000)}.`;
    now[q].push(said);
    wanted[q].push(said);
  }
  if (!changes.length) continue;
  const N = text(now), got = await revertSteps(changes, N);
  terms++;
  if ((got.left.length || got.text !== text(wanted)) && failed++ < 5) console.error(`case ${t} in terms: not in full\n--- before\n${B}--- after\n${changes.map((c) => c[1]).join('--- then\n')}--- now\n${N}--- got ${JSON.stringify(got.left)}\n${got.text}`);
}
// ---- sentences that are alike, phrases moved, very short sentences ----
const NTH = ['first', 'second', 'third', 'fourth'], alike = (k) => `The ${NTH[k]} sample was heated to ${40 + 20 * k} degrees.`;
const PHRASES = ['despite heavy rain', 'with great care', 'before the storm', 'after long talks'], SHORT = ['The pump failed.', 'Nobody was hurt.', 'It works.', 'We agree.'];
const close = {};
for (let t = first; t < first + CASES; t++) {
  seed = Math.imul(t, 32452843);
  ids = 0;
  const own = () => sentence(5 + rnd(4)).map((x) => x.s).join(' ');
  const rows = Array.from({ length: 5 }, () => [own(), own()]), put = (r, i, s) => r[i].splice(at(r[i]), 0, s);
  const text = (r) => `\\begin{document}\n${r.map((s) => s.join(' ')).join('\n\n')}\n\\end{document}\n`;
  const kind = pick(['parallel', 'parallel moved', 'phrase moved', 'phrase cut', 'short again', 'short cut']), i = rnd(5), j = (i + 1 + rnd(4)) % 5, k = rnd(4), phrase = PHRASES[k];
  const sentenceOf = /^parallel/.test(kind) ? alike(k) : SHORT[k], add = (s) => s.replace(/\.$/, ` ${phrase}.`);
  if (!/^phrase/.test(kind)) put(rows, i, sentenceOf);
  const B = text(rows), after = structuredClone(rows);
  if (/^phrase/.test(kind)) after[i][0] = add(after[i][0]); else after[i] = after[i].filter((s) => s !== sentenceOf);
  // something else to take back in every case
  after[j][1] = after[j][1].replace(/ \S+\.$/, ' changed.');
  const A = text(after), now = structuredClone(after), wanted = structuredClone(rows);
  if (kind === 'parallel') { const s = alike((k + 1 + rnd(3)) % 4), n = rnd(2) * 2; for (const r of [now, wanted]) if (n) r[j].push(s); else r[j].unshift(s); }
  if (kind === 'parallel moved') put(now, j, alike(k).replace('heated', pick(['slowly heated', 'warmed', 'heated'])));
  if (/^phrase/.test(kind)) now[i][0] = rows[i][0];
  if (kind === 'phrase moved') now[j][0] = add(now[j][0]);
  if (kind === 'short again') put(now, j, SHORT[k]);
  const N = text(now), got = await revertText(B, A, N), bad = [];
  const times = (s) => got.text.split(s).length - 1, why = got.left.map((l) => l.why);
  if (/^(?:parallel|phrase cut|short cut)$/.test(kind) && (got.left.length || got.text !== text(wanted))) bad.push('not in full');
  if (kind === 'parallel moved' && (times(`The ${NTH[k]} sample`) !== 1 || !why.includes('not-back'))) bad.push('it stands twice or is not named');
  if (kind === 'phrase moved' && (times(phrase) !== 1 || !got.left.some((l) => l.why === 'moved' && l.text.includes(phrase)))) bad.push('the phrase is not named');
  if (kind === 'short again' && (times(SHORT[k]) !== 1 || !why.includes('not-back'))) bad.push('it stands twice or is not named');
  if (got.text.includes('changed.')) bad.push('the rest did not come back');
  close[kind] = (close[kind] ?? 0) + 1;
  if (bad.length && failed++ < 5) console.error(`case ${t} alike (${kind}): ${bad.join('; ')}\n--- before\n${B}--- after\n${A}--- now\n${N}--- got ${JSON.stringify(got.left)}\n${got.text}`);
}
console.log(`revert-structures: alike ${JSON.stringify(close)}`);
console.log(`revert-structures: in steps ${JSON.stringify(steps)}, with repeated terms ${terms}`);
check(steps.plainFull > steps.plain / 2, 'most edits to plain prose in steps go in full');
console.log(`revert-structures: ${JSON.stringify(tally)}, words in plain prose taken back in full ${plain.full} of ${plain.all}`);
check(!failed, `${failed} of ${CASES} cases went wrong`);
check(tally.full > CASES / 10 && tally.none + tally.partial > CASES / 10, 'both outcomes were seen');
check(plain.full > plain.all / 2, 'most edits to plain prose go in full');
console.log('revert-structures: all assertions passed');
