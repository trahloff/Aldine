/**
 * A rule that throws costs the thing it was about, not the paper. Rules write
 * into trees and into what they know of the paper, so nobody could take half
 * of one back: the paper is made again from its files instead, and the thing
 * is put aside, a formula first from the rules that need the whole paper, then
 * from being read at all; a table is told as paragraphs, a drawing without its
 * words. A paper without such a rule is made once, as ever.
 *
 * The run of a long paper takes a good part of the time there is: when a rule
 * for the whole paper throws there, all of them are left out at once.
 *
 * What reads the whole paper for what it means by its signs (gathered()) is
 * about no single thing: where it throws, that one kind of evidence is
 * missing, and the paper goes on.
 *
 * Only tag.js's tagAnyway() does so, for the compiler's own process. tag()
 * throws, and so every test hears of the rule.
 */
const { Refused } = require('./lua/refused.js');
const { TooDeep } = require('./depth.js');

/** Things of a paper put aside one after the other; with more, no formula has the rules of the paper. */
const MOST_THINGS = 3;
/** Runs in all. */
const MOST_RUNS = 7;
/** With a run that takes more than this share of the time left there is none to put one thing aside after the other. */
const SHORT = 1 / 5;
/** Lines for the log. */
const MOST_LINES = 20;
/** How far a thing is put aside: without the rules that need the whole paper, or not read at all. */
const PLAIN = 1;
const UNREAD = 2;

let aside = new Map();
/** Those of them that rules were about when one threw, whether that was the reason or not. */
let guessed = new Set();
/** Lines for the log and how often each; null for who wants to hear of every rule that throws. */
let faults = null;
let isHalfDone = false;
let isBare = false;
/** What was made of the things put aside, by their keys: { shown, event }. */
let told = new Map();
/** The key of the thing a rule was last about. */
let last = null;
/** The kinds of evidence nobody asks for any more, as what gathers them threw, each with the event it was about, if any. */
let silent = new Map();
/** Whether the rules that need the whole paper are at work: what is put aside is none of their business. */
let isInPaper = false;
const ofTrees = new WeakMap();

const kindOf = (key) => key.split(' ', 1)[0];
/** How far the thing with this key is put aside, or 0. */
const levelOf = (key) => (key && aside.get(key)) || 0;

/**
 * What `work` returns, which makes a thing of the page; its elements know the
 * thing. `instead`: how it is told when put aside, or null, as by who asks;
 * then `pieces()` tells its page. A run in which something threw here goes on,
 * only to meet all else that throws, and is made again: each is left half done.
 */
function making(kind, node, work, instead, pieces) {
  const key = `${kind} ${node.from}`;
  let made = null;
  if (levelOf(key) < UNREAD) {
    try { made = work(); } catch (error) {
      if (!faults || isOfDocument(error)) throw error;
      noteFault(error, key);
      aside.set(key, UNREAD);
      isHalfDone = true;
      made = instead();
    }
  } else made = instead();
  if (Array.isArray(made)) for (const x of made) if (x.role) x.guarded ??= key;
  if (levelOf(key)) told.set(key, { shown: Array.isArray(made) ? made.find((x) => x.role || x.pieces) : { pieces: pieces?.() || [] }, event: node.event });
  return made;
}
/** The evidence `gather` finds in the paper, or `nothing()` where it throws, then and from then on. */
function gathered(kind, gather, nothing, event) {
  if (!faults) return gather();
  if (silent.has(kind)) return nothing();
  const before = last;
  try { return gather(); } catch (error) {
    if (isOfDocument(error)) throw error;
    noteFault(error, 'evidence');
    silent.set(kind, event);
    last = before;
    return nothing();
  }
}
/** The same for each method of `names`, { name: nothing }, that gathers evidence and keeps it in the object. */
function gathers(Class, names) {
  for (const [name, nothing] of Object.entries(names)) {
    const own = Class.prototype[name];
    Class.prototype[name] = function gathering(...args) { return faults ? gathered(name, () => own.apply(this, args), nothing) : own.apply(this, args); };
  }
}
/** A step that tells something of the document from evidence of its own: left out when it throws, in a run without what it had half done. */
function attempted(kind, work) {
  gathered(kind, () => { try { work(); } catch (error) { if (faults && !isOfDocument(error)) isHalfDone = true; throw error; } }, () => {});
}
/** Ends a run that is made again in any case. */
function settle() { if (isHalfDone) throw new Error('made again'); }

/** Says that rules are about this element or tree now. */
function about(x) { const key = x?.guarded || ofTrees.get(x); if (key && !(isInPaper && levelOf(key))) last = key; }
/** What rules are about; and, once `x` and its like have all been looked at, what they were about before: a rule that throws behind them is about none of these. */
const atHand = () => last;
const backTo = (key) => { last = key; };

/** Formulas, or what was made of them: whoever goes through them says which one it is at. */
class Watched extends Array {
  // written out, for a generator takes several times as long
  [Symbol.iterator]() {
    const before = last;
    const all = this;
    let i = 0;
    return {
      next() {
        if (i < all.length) { const value = all[i++]; about(value); return { value, done: false }; }
        if (i !== Infinity) { last = before; i = Infinity; }
        return { value: undefined, done: true };
      },
      [Symbol.iterator]() { return this; },
    };
  }
}
/** What the array methods do, each told of the thing at hand first; written out as V8 has no fast way for those of a class of its own. */
Object.assign(Watched.prototype, {
  forEach(visit) { const before = last; for (let i = 0; i < this.length; i++) { about(this[i]); visit(this[i], i, this); } last = before; },
  filter(visit) { const before = last; const found = new Watched(); for (let i = 0; i < this.length; i++) { const x = this[i]; about(x); if (visit(x, i, this)) found.push(x); } last = before; return found; },
  map(visit) { const before = last; const made = new Watched(); for (let i = 0; i < this.length; i++) { about(this[i]); made.push(visit(this[i], i, this)); } last = before; return made; },
  flatMap(visit) { const before = last; const made = new Watched(); for (let i = 0; i < this.length; i++) { about(this[i]); const y = visit(this[i], i, this); if (Array.isArray(y)) for (const z of y) made.push(z); else made.push(y); } last = before; return made; },
  some(visit) { const before = last; let is = false; for (let i = 0; i < this.length && !is; i++) { about(this[i]); is = !!visit(this[i], i, this); } last = before; return is; },
  every(visit) { const before = last; let are = true; for (let i = 0; i < this.length && are; i++) { about(this[i]); are = !!visit(this[i], i, this); } last = before; return are; },
  find(visit) { const before = last; let found; for (let i = 0; i < this.length; i++) { about(this[i]); if (visit(this[i], i, this)) { found = this[i]; break; } } last = before; return found; },
});

/** What `read` returns, the rules that need the whole paper, for which formulas that are put aside have no tree. */
function readingPaper(formulas, read) {
  for (const x of formulas) if (x.guarded && x.tree) ofTrees.set(x.tree, x.guarded);
  const hidden = isBare ? formulas : formulas.filter((x) => levelOf(x.guarded));
  const kept = hidden.map(({ tree, mathml }) => ({ tree, mathml }));
  for (const x of hidden) x.tree = x.mathml = null;
  isInPaper = true;
  try { return read(isBare); } catch (error) {
    if (error && typeof error === 'object') error.isOfPaper = true;
    throw error;
  } finally {
    isInPaper = false;
    hidden.forEach((x, i) => Object.assign(x, kept[i]));
  }
}

/** A name for the log: where it threw and the rule that was at work, never what the document says. */
function ruleOf(error) {
  const frames = [...String(error?.stack || '').matchAll(/^\s+at (?:async )?(?:new )?(\S+) \(.*[\\/]access[\\/]((?:[\w-]+[\\/])*[\w-]+\.js):(\d+):\d+\)$/gm)].map(([, name, file, line]) => ({ name: name.replace(/^.*\./, ''), at: `${file}:${line}` })).filter((x) => x.at !== 'guard.js');
  const rule = frames.find((x) => /^(?:tell|read|weigh|agree|find|describe|join|mark|say|name|interpret|clarify|speech|mathml)/.test(x.name)) || frames[0];
  if (!rule) return `an unknown rule: ${error?.name || 'Error'}`;
  return `${rule.name}${frames[0] !== rule ? `, in ${frames[0].name}` : ''} (${frames[0].at}): ${error?.name || 'Error'}`;
}

/** Errors that say something of the document or of the machine, and nothing of a rule. */
const isOfDocument = (error) => error instanceof Refused || error instanceof TooDeep || (error instanceof RangeError && !/call stack/.test(error.message)) || error?.errno !== undefined || ['ERR_FS_FILE_TOO_LARGE', 'ERR_STRING_TOO_LONG'].includes(error?.code);

function noteFault(error, key) {
  const line = `${ruleOf(error)}, at ${key === 'evidence' ? 'the evidence' : key ? `a ${kindOf(key)}` : 'the paper'}`;
  if (faults.size < MOST_LINES || faults.has(line)) faults.set(line, (faults.get(line) || 0) + 1);
}

/** Puts aside what rules were about when one threw; whether that can help. `isLong`: there is no time to try one thing after the other. */
function putAside(error, isLong) {
  const level = error?.isOfPaper && kindOf(last || '') !== 'table' ? PLAIN : UNREAD;
  if (last && levelOf(last) < level && !(isLong && error?.isOfPaper && !isBare)) {
    aside.set(last, level);
    guessed.add(last);
    if (guessed.size <= MOST_THINGS || isBare) return true;
  } else if (isBare) return false;
  // too many, or nobody knows which: the rules are left out, and nothing is blamed that only stood beside
  isBare = true;
  for (const key of guessed) aside.delete(key);
  return true;
}

/**
 * What make() returns, made again without the thing a rule threw at, as often
 * as that helps; { made, faults }, a line for the log each. The first error is
 * thrown when nothing helps. `until`: when it has to be done, in ms as of Date.now().
 */
function anyway(make, until = Infinity) {
  let first = null;
  faults = new Map();
  try {
    for (let run = 1; ; run++) {
      last = null;
      told = new Map();
      isHalfDone = false;
      const start = Date.now();
      try {
        const made = make();
        if (!isHalfDone) return { made, faults: [...faults].map(([line, n]) => (n > 1 ? `${line}, ${n} times` : line)) };
      } catch (error) {
        if (!isHalfDone) {
          first ??= error;
          if (isOfDocument(error)) throw first;
          noteFault(error, last);
          if (!putAside(error, Date.now() - start > SHORT * (until - start))) throw first;
        }
      }
      if (run === MOST_RUNS) throw first || new Error(`rules throw again and again: ${[...faults.keys()].join('; ')}`);
    }
  } finally {
    aside = new Map();
    guessed = new Set();
    silent = new Map();
    told = new Map();
    faults = null;
    isBare = isHalfDone = false;
    last = null;
  }
}

/** One line of the report for each way in which something is told more plainly; `pageOf`: the page of an element. */
function notesOnAsides(pageOf) {
  const notes = [];
  const add = (is, one, many) => {
    const all = [...aside].filter(([key, how]) => is(kindOf(key), how)).map(([key]) => ({ page: pageOf(told.get(key)?.shown), event: told.get(key)?.event })).sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity));
    if (!all.length) return;
    const [{ page, event }] = all;
    notes.push({ kind: 'unsure', text: all.length === 1 ? one : `${all.length} ${many}${page ? `, the first on page ${page}` : ''}`, page, event });
  };
  if (isBare) notes.push({ kind: 'unsure', text: 'The formulas are read more plainly than usual, because a rule for their words failed', page: null });
  else add((_, how) => how === PLAIN, '1 formula is read more plainly than the others, because a rule for its words failed', 'formulas are read more plainly than the others, because a rule for their words failed');
  const calls = [...silent].filter(([kind]) => /^call /.test(kind));
  if (silent.size > calls.length) notes.push({ kind: 'unsure', text: 'Some signs are told more plainly than usual, because a rule that looks through the paper for what they mean failed', page: null });
  if (calls.length) notes.push({ kind: 'unsure', text: `${calls.length === 1 ? '1 heading, caption or picture was' : `${calls.length} headings, captions or pictures were`} not recognised, because a rule for it failed`, page: null, event: calls[0][1] });
  add((kind, how) => kind === 'formula' && how === UNREAD, '1 formula is read as it is typed, because a rule for its words failed', 'formulas are read as they are typed, because a rule for their words failed');
  add((kind) => kind === 'table', '1 table is read without its rows and columns, because a rule for it failed', 'tables are read without their rows and columns, because a rule for them failed');
  add((kind, how) => kind === 'drawing' && how === UNREAD, 'Nothing is said of what 1 drawing shows, because a rule for it failed', 'drawings have no words of what they show, because a rule for them failed');
  add((kind, how) => kind === 'derivation' && how === UNREAD, '1 derivation is read as its lines, because a rule for it failed', 'derivations are read as their lines, because a rule for them failed');
  return notes;
}

module.exports = { making, gathered, gathers, attempted, settle, about, atHand, backTo, Watched, readingPaper, anyway, notesOnAsides, };
