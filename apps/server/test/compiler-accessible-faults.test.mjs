/**
 * A rule that throws costs the formula, table or drawing it was about and not
 * the paper (apps/compiler/access/guard.js): in every step that looks at a
 * formula of these papers one is planted that throws there. And it is seen: by
 * the author in the report, by us in the log, and in every test, as tag()
 * itself keeps nothing back. Needs no TeX.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const papers = path.join(here, 'fixtures/accessible');
Error.stackTraceLimit = 200;

// ---- plants, before anything takes these functions
/** Told of each tree when it has been read, before its first words. */
let onTree = null;
/** Told of the paper before any rule for the whole of it. */
let onPaper = null;
/** The function named here throws when it is called next. */
let broken = null;
const wrap = (file, name, around) => { const module = require(path.join(access, file)); const own = module[name]; module[name] = (...args) => around(own, args); };
/** Kinds of evidence asked for, and what is done with the next: { kind, atEnd, how }. */
const kinds = new Set();
const declared = new Set();
let evidence = null;
/** Told of the record before anything looks at it. */
let onRecord = null;
const gathering = (kind, gather) => {
  kinds.add(kind);
  if (evidence?.kind !== kind) return gather();
  if (evidence.atEnd) gather();
  return evidence.how();
};
wrap('guard.js', 'gathered', (own, [kind, gather, nothing, ...more]) => own(kind, () => gathering(kind, gather), nothing, ...more));
wrap('guard.js', 'attempted', (own, [kind, work]) => own(kind, () => gathering(kind, work)));
wrap('guard.js', 'gathers', (own, [Class, names]) => {
  for (const name of Object.keys(names)) { declared.add(name); const work = Class.prototype[name]; Class.prototype[name] = function planted(...args) { return gathering(name, () => work.apply(this, args)); }; }
  return own(Class, names);
});
wrap('record.js', 'readRecord', (own, args) => { const record = own(...args); onRecord?.(record); return record; });
wrap('clarify.js', 'clarify', (own, args) => { const tree = own(...args); onTree?.(tree); return tree; });
for (const [file, name] of [['tables.js', 'table'], ['drawings.js', 'wordsOfDrawing'], ['derivations.js', 'derivationsOf']]) wrap(file, name, (own, args) => { if (broken === name) { broken = null; throw new TypeError('planted'); } return own(...args); });
wrap('paper.js', 'readPaper', (own, args) => { onPaper?.(args[0]); if (broken === 'readPaper') throw new TypeError('planted'); return own(...args); });
const { tag, tagAnyway } = require(path.join(access, 'tag.js'));
const { each } = require(path.join(access, 'elements.js'));

const read = (name, file) => fs.readFileSync(path.join(papers, name, file));
const given = (name) => ({ pdf: read(name, 'main.pdf'), dir: path.join(papers, name), rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
const whole = (name) => tag({ ...given(name), record: read(name, 'main.record') });
const anyway = (name, before = () => {}) => tagAnyway(given(name), () => { before(); return read(name, 'main.record'); });
const formulasOf = ({ web }) => { const all = []; each(web.doc, (x) => { if (x.role === 'Formula') all.push(x); }); return all; };

const PARTS = ['base', 'script', 'low', 'high', 'top', 'bottom'];
const leavesOf = (x) => (!x || typeof x !== 'object' ? [] : typeof x.text === 'string' ? [x] : [...PARTS.map((k) => x[k]), ...(x.kids || []), ...(x.rows || []).flat()].flatMap(leavesOf));
/** The functions that were called when `at` was, from inside to outside. */
const callers = () => [...new Error().stack.matchAll(/^\s+at (?:new )?(\S+) \(.*[\\/]access[\\/]/gm)].map((m) => m[1].replace(/^.*\./, '')).filter((name) => !/^gather(?:ed|ing)$/.test(name));
/** The function under `readFormulas`, `finish`, `tag` or the maker of formulas that is at work: the rule. */
const BOUNDS = new Set(['readFormulas', 'finish', 'tag', 'formulaWithout']);
const ruleAt = () => { const names = callers(); const at = names.findIndex((name) => BOUNDS.has(name)); return at > 0 ? `${names[at]} ${names[at - 1]}` : null; };

const lettersOf = (tree) => leavesOf(tree).map((x) => x.text).join(' ');
/** Has `look` called whenever the first letter of the formula with these letters is asked for. */
function watch(letters, look) {
  onTree = (tree) => {
    if (lettersOf(tree) !== letters) return;
    const [leaf] = leavesOf(tree);
    const { text } = leaf;
    let isLooking = false;
    Object.defineProperty(leaf, 'text', { enumerable: true, configurable: true, get() { if (!isLooking) { isLooking = true; try { look(); } finally { isLooking = false; } } return text; }, set(value) { Object.defineProperty(leaf, 'text', { value, writable: true, enumerable: true, configurable: true }); } });
  };
}

const SILENT = /^Some signs are told more plainly than usual, because a rule that looks through the paper for what they mean failed$/;
const steps = new Set();
/** Steps in which nobody can say which formula it was: all are told plainly. */
const wholesale = new Set();
for (const [paper, nth] of [['evidence-from-the-text', [0, 9, 20]], ['derivations', [1]], ['powers-with-a-reason', [3]], ['told-in-german', [0]]]) {
  const before = whole(paper);
  const own = formulasOf(before).map((x) => x.alt);
  const all = [];
  onTree = (tree) => all.push(lettersOf(tree));
  whole(paper);
  for (const n of nth.map((i) => all[i])) {
    eq(all.filter((x) => x === n).length, 1, `one formula is ${n}`);
    const rules = new Set();
    watch(n, () => { const rule = ruleAt(); if (rule) rules.add(rule); });
    whole(paper);
    check(rules.size > 5, `rules look at formula ${n} of ${paper}: ${rules.size}`);
    for (const rule of rules) {
      const what = `${paper}, formula ${n}: ${rule}`;
      const plain = [];
      onPaper = (doc) => { plain.length = 0; each(doc, (x) => { if (x.role === 'Formula') plain.push({ x, alt: x.alt }); }); };
      const plant = () => watch(n, () => { if (ruleAt() === rule) throw new TypeError('planted'); });
      // loud wherever tag() is called
      plant();
      let isLoud = false;
      try { whole(paper); } catch (error) { isLoud = error.message === 'planted'; }
      if (!isLoud) continue;
      steps.add(rule);
      let made = null;
      const again = () => { plant(); return read(paper, 'main.record'); };
      try { made = tagAnyway(given(paper), again); } catch (error) { check(false, `${what} costs the paper: ${error.stack}`); }
      const notes = made.report.notes.filter((x) => /because a rule/.test(x.text));
      if (SILENT.test(notes[0]?.text)) { eq([notes.length, formulasOf(made).length], [1, own.length], `${what}: all formulas are there`); continue; }
      if (/^The formulas are read more plainly than usual, because a rule for their words failed$/.test(notes[0]?.text)) { wholesale.add(rule); eq(formulasOf(made).length, own.length, `${what}: all formulas are there`); continue; }
      eq([notes.length, notes[0]?.kind, /^1 (?:formula is read (?:more plainly than the others|as it is typed), because a rule for its words|derivation is read as its lines, because a rule for it) failed$/.test(notes[0]?.text), notes[0]?.page > 0], [1, 'unsure', true, true], `${what}: a line in the report, ${notes.map((x) => x.text)}`);
      check(made.faults.length > 0 && made.faults.every((x) => /^\w+(?:, in \w+)? \([\w/-]+\.js:\d+\): TypeError, at a (?:formula|derivation)$/.test(x)), `${what}: a line in the log, ${made.faults}`);
      const now = formulasOf(made);
      if (/derivation/.test(notes[0].text)) { check(now.length > own.length, `${what}: its lines are formulas`); continue; }
      eq(now.length, own.length, `${what}: all formulas are there`);
      const changed = now.flatMap((x, i) => (x.alt === own[i] ? [] : [i]));
      const isTyped = /as it is typed/.test(notes[0].text);
      check(changed.length < 3, `${what}: the others are told as before, ${changed.map((i) => `${own[i]} -> ${now[i].alt}`)}`);
      if (!isTyped) for (const i of changed) { const first = plain.find((y) => y.x === now[i]); check(!first || first.alt === now[i].alt || changed.length > 1, `${what}: the words of the first step, ${first?.alt} -> ${now[i].alt}`); }
      check(now.every((x) => x.alt && !/undefined/.test(x.alt)), `${what}: words`);
    }
    onTree = onPaper = null;
  }
}
check(steps.size > 30, `steps with a rule that throws: ${[...steps]}`);
eq([...wholesale], [], 'steps in which nobody can say which formula it was');

// ---- what looks through the whole paper for what it means by its signs: one kind of evidence is missing, and nothing else
const endless = (n = 0) => endless(n + 1) + 1;
const plantedError = () => { throw new TypeError('planted'); };
const silentIn = (made) => made.report.notes.filter((x) => /because a rule/.test(x.text)).map((x) => x.text);
{
  const asked = new Map();
  for (const paper of ['spanish', 'names-in-commands', 'tableaux', 'marks-in-amsart', 'margin', 'units-in-italics', 'evidence-from-the-text']) {
    kinds.clear();
    const own = formulasOf(whole(paper)).length;
    // of the calls of commands one of each paper is enough
    const [call, ...others] = [...kinds].filter((x) => /^call /.test(x));
    for (const kind of [...kinds].filter((x) => !asked.has(x) && !others.includes(x))) {
      asked.set(kind, paper);
      const note = kind === call ? /^1 heading, caption or picture was not recognised, because a rule for it failed$/ : SILENT;
      evidence = { kind, how: plantedError };
      let error = null;
      try { whole(paper); } catch (e) { error = e; }
      eq(error?.message, 'planted', `evidence ${kind}: tag() keeps nothing back`);
      for (const [atEnd, how] of [[false, plantedError], [true, plantedError], [false, endless]]) {
        evidence = { kind, atEnd, how };
        let runs = 0;
        let made = null;
        try { made = anyway(paper, () => runs++); } catch (e) { check(false, `evidence ${kind} of ${paper} costs the paper: ${e.stack.slice(0, 900)}`); }
        eq([formulasOf(made).length, silentIn(made).length, note.test(silentIn(made)[0]), runs < 3], [own, 1, true, true], `evidence ${kind} of ${paper}: ${silentIn(made)}, ${runs} runs`);
        eq([made.faults.length, new RegExp(`: ${how === endless ? 'RangeError' : 'TypeError'}, at the evidence$`).test(made.faults[0])], [1, true], `evidence ${kind}: a line in the log, ${made.faults}`);
      }
      evidence = null;
    }
  }
  eq([...declared].filter((x) => !asked.has(x)), [], 'evidence no paper here is asked for');
  check(asked.size > 40, `kinds of evidence: ${asked.size}, ${[...asked.keys()]}`);
}

// ---- and whoever is not among them: each function that looks at the lists of TeX before a formula is read
for (const paper of ['evidence-from-the-text', 'powers-with-a-reason']) {
  const lookers = () => { const names = callers(); const at = names.findIndex((name) => name === 'Builder' || name === 'MathList'); return at > 0 ? names[at - 1] : null; };
  const spy = (look) => { onRecord = ({ formulas }) => {
    const seen = new Set();
    const [first] = formulas.filter((list) => list?.length > 2).flatMap(function find(x) { if (!x || typeof x !== 'object' || seen.has(x)) return []; seen.add(x); return x.c !== undefined && x.f !== undefined ? [x] : Object.values(x).flatMap(find); });
    const { c } = first;
    let isLooking = false;
    Object.defineProperty(first, 'c', { enumerable: true, configurable: true, get() { if (!isLooking) { isLooking = true; try { look(); } finally { isLooking = false; } } return c; } });
  }; };
  const found = new Set();
  spy(() => { const name = lookers(); if (name) found.add(name); });
  const own = formulasOf(whole(paper)).length;
  check(found.size > 5, `functions that look at the lists of ${paper}: ${[...found]}`);
  for (const name of found) for (const how of [plantedError, endless]) {
    spy(() => { if (lookers() === name) how(); });
    let made = null;
    try { made = anyway(paper); } catch (e) { check(false, `${name} costs ${paper}: ${e.stack.slice(0, 900)}`); }
    eq(formulasOf(made).length, own, `${name}: all formulas are there`);
  }
  onRecord = null;
}

// ---- a rule that calls itself without end, at one formula
for (const rule of ['formulaWithout speech', 'formulaWithout mathml', 'readFormulas tell', 'readFormulas weigh']) {
  const paper = 'evidence-from-the-text';
  const own = formulasOf(whole(paper)).length;
  const all = [];
  onTree = (tree) => all.push(lettersOf(tree));
  whole(paper);
  let isMet = false;
  watch(all[9], () => { if (ruleAt() === rule) { isMet = true; endless(); } });
  const again = onTree;
  const start = Date.now();
  let made = null;
  try { made = anyway(paper, () => { onTree = again; }); } catch (e) { check(false, `${rule} without end costs the paper: ${e.stack.slice(0, 600)}`); }
  onTree = null;
  if (!isMet) { check(false, `${rule} does not look at formula ${all[9]}`); continue; }
  eq([formulasOf(made).length, silentIn(made).length, made.faults.every((x) => /: RangeError, at a formula$/.test(x))], [own, 1, true], `${rule} without end: ${silentIn(made)}, ${made.faults}`);
  check(Date.now() - start < 20000, `${rule} without end: ${Date.now() - start} ms`);
}

// ---- a drawing in a formula that nobody can tell: each such formula is told as it is typed
{
  const { Builder } = require(path.join(access, 'build.js'));
  const own = Builder.prototype.tellDrawing;
  const paper = 'drawings-by-hand-in-formulas';
  const before = formulasOf(whole(paper)).length;
  let asked = 0;
  Builder.prototype.tellDrawing = function planted() { asked++; throw new TypeError('planted'); };
  let made = null;
  try { made = anyway(paper); } catch (e) { check(false, `a drawing in a formula costs the paper: ${e.stack.slice(0, 600)}`); }
  Builder.prototype.tellDrawing = own;
  eq([asked > 5, formulasOf(made).length, silentIn(made).length], [true, before, 1], `drawings in formulas: ${asked}, ${silentIn(made)}`);
}

// ---- a table, a drawing and a derivation, each with a rule of its own that throws
for (const [paper, name, text, isIn] of [
  ['evidence-from-the-text', 'table', '1 table is read without its rows and columns, because a rule for it failed', (doc) => (doc.match(/^ *Table/gm) || []).length < (whole('evidence-from-the-text').outline.match(/^ *Table/gm) || []).length],
  ['derivations', 'derivationsOf', '1 derivation is read as its lines, because a rule for it failed', () => true],
  ['derivations', 'wordsOfDrawing', 'Nothing is said of what 1 drawing shows, because a rule for it failed', (doc) => /Figure alt=[^\n]*no description by the author yet/.test(doc)],
]) {
  broken = name;
  let error = null;
  try { whole(paper); } catch (e) { error = e; }
  eq(error?.message, 'planted', `${name}: tag() keeps nothing back`);
  let runs = 0;
  const made = anyway(paper, () => { if (!runs++) broken = name; });
  const notes = made.report.notes.filter((x) => /because a rule/.test(x.text));
  eq([notes.map((x) => x.text), notes[0]?.page > 0, notes[0]?.file, notes[0]?.line > 0, runs], [[text], true, 'main.tex', true, 2], `${name}: a line in the report`);
  check(isIn(made.outline), `${name}: told in the plain way: ${made.outline}`);
  eq(made.faults.length, 1, `${name}: a line in the log`);
}

// ---- more than one
{
  const paper = 'evidence-from-the-text';
  const own = formulasOf(whole(paper));
  const notesOn = (made) => made.report.notes.filter((x) => /because a rule/.test(x.text)).map((x) => x.text);
  const plantIn = (rule) => { onTree = (tree) => { const [leaf] = leavesOf(tree); if (!leaf) return; const { text } = leaf; Object.defineProperty(leaf, 'text', { enumerable: true, configurable: true, get() { if (ruleAt() === rule) throw new TypeError('planted'); return text; } }); }; };
  // the words of every formula: a second run is enough for all of them
  plantIn('formulaWithout speech');
  let runs = 0;
  let made = anyway(paper, () => runs++);
  eq([runs, notesOn(made).length, formulasOf(made).length], [2, 1, own.length], 'no formula can be read');
  check(new RegExp(`^${own.length} formulas are read as they are typed, because a rule for their words failed, the first on page 1$`).test(notesOn(made)[0]), notesOn(made)[0]);
  check(formulasOf(made).some((x) => x.alt.includes('\\')), 'typed as in the source');
  check(made.faults.length < 20 && made.faults.some((x) => /TypeError, at a formula, \d+ times$/.test(x)), `a line for each place: ${made.faults}`);
  // a rule of the paper at every formula: after three of them all are told without the rules of the paper
  plantIn('readFormulas tell');
  runs = 0;
  made = anyway(paper, () => runs++);
  eq([runs <= 5, notesOn(made)], [true, ['The formulas are read more plainly than usual, because a rule for their words failed']], 'a rule that always throws');
  eq(formulasOf(made).length, own.length, 'and all formulas are there');
  // a paper so long that there is no time to put one after the other aside: at once
  const late = (name) => { runs = 0; return tagAnyway({ ...given(name), until: Date.now() + 1 }, () => { runs++; return read(name, 'main.record'); }); };
  made = late(paper);
  eq([runs, notesOn(made), formulasOf(made).length], [2, ['The formulas are read more plainly than usual, because a rule for their words failed'], own.length], 'a rule that always throws, in a long paper');
  // a formula nobody can read costs the others nothing there either
  plantIn('formulaWithout speech');
  made = late(paper);
  eq([runs, /^\d+ formulas are read as they are typed/.test(notesOn(made)[0]), notesOn(made).length], [2, true, 1], 'formulas that cannot be read, in a long paper');
  onTree = null;
  // what nobody can leave out costs the paper, as before, and says what it was
  broken = 'readPaper';
  let error = null;
  try { anyway(paper); } catch (e) { error = e; }
  eq(error?.message, 'planted', 'the first error');
  broken = null;
  eq([anyway(paper).faults, notesOn(anyway(paper))], [[], []], 'and nothing of it is left for the next paper');
}
