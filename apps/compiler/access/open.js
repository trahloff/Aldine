/**
 * What the writer has told one way although another was possible: x^k as a power
 * or with a label, a bar as "given" or by its name. It is written down after the
 * paper has been read, one entry for a notation, with what it rests on: the
 * place itself, the rest of the paper, or nothing, where a sign has its plain
 * name or a script is "superscript". The author can be asked what is meant.
 * The answer is a comment in the paper, % !say m^a = label, which beats all
 * rules, as the author knows; everywhere but for a sign at a place where the
 * formula itself shows another meaning.
 */

const { each } = require('./elements.js');
const { eachNode, partsOf } = require('./nodes.js');
const { SCRIPTED, alone, highOf, isLetter, keyOfName, keyOfScript, letterOf, lowOf, notationOf, typedScript } = require('./notation.js');
const { SURE, weighPowers } = require('./powers.js');
const { LINE, WORTH_ASKING, isLabelByLook } = require('./raised.js');
const { speech } = require('./speech.js');

const plain = (x) => (x?.text || '').normalize('NFKC');

/** How much is open: nothing where the author or the place tells it, little where the paper does, all where nothing does. */
const DOUBT = { author: 0, place: 0, paper: 0.2, nothing: 1 };
/** At most so many signs of a notation, entries of a paper, questions, of which the app shows some first, and answered ones. */
const LONGEST = 24;
const MOST = 200;
const QUESTIONS = 20;
/** So many of them the app shows at once, and so many of these are about tables at most. */
const SHOWN = 5;
const TABLES_SHOWN = 2;
/** A script is asked after where it stands so often: "superscript" is never false, and a question costs the author more than it does a listener now and then. */
const SCRIPTS = 6;
/** A name is asked after where at least so many of its places are likely told wrongly: one that stands once, if it is more likely a name than a product. Of these questions one in nine was needed in papers people had read, of those below one in twenty. */
const WRONG_NAMES = 0.5;
/** What it costs a listener where the telling is wrong: one that says something else, a row of values told as heads, against one that only says too little, "superscript", "vertical bar" or a name by its letters. */
const HARM = { sense: 3, clumsy: 1 };
/** The chance that a sign told by its name alone has a meaning in the paper, where nobody has counted. */
const UNKNOWN = 0.5;
/** From this chance on that a word for a sign is wrong the author is asked, though the paper speaks for it. */
const SHAKY = 0.25;
const ANSWERED = 40;
/** At most so many signs of an answer, of a notation in one, and of all its notations. */
const ANSWER = 60;
const TYPED = 80;
const TYPED_ALL = 200;
/** At most so many signs of a question: the dialog takes no more. */
const ASKED = 80;

/** A part of a formula as it is written, in one line: x_i^{k+1}. */
function written(x) {
  if (!x || x.type === 'mspace') return '';
  if (x.type === 'mfrac') return `${written(x.top)}/${written(x.bottom)}`;
  const inBraces = (y) => { const text = written(y); return [...text].length > 1 ? `{${text}}` : text; };
  if (SCRIPTED.test(x.type)) return `${written(x.base)}${lowOf(x) ? `_${inBraces(lowOf(x))}` : ''}${highOf(x) ? `^${inBraces(highOf(x))}` : ''}`;
  if (x.type === 'mover' || x.type === 'munder') return x.accent ? `${written(x.base)}${/^[\u0300-\u036f\u20d0-\u20ff]$/.test(x.script?.text || '') ? x.script.text : ''}` : `${written(x.base)}${x.type === 'mover' ? '^' : '_'}${inBraces(x.script)}`;
  return typeof x.text === 'string' ? x.text : partsOf(x).map(written).join('');
}
const short = (text) => ([...text].length > LONGEST ? `${[...text].slice(0, LONGEST - 1).join('')}…` : text);

/** A copy of a node to be told another way. */
const copyOf = (x) => (Array.isArray(x) ? x.map(copyOf) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([key, value]) => [key, key === 'pair' ? value : copyOf(value)])) : x);

// ---- powers and labels
/** What a script rests on, by its node: kept from when the powers were weighed. */
const reasons = new WeakMap();
/** Keeps why each script of these formulas is told as it is; for the list alone. */
function noteReasons(formulas, known) {
  for (const x of formulas) if (/<m(?:sup|subsup|multiscripts)/.test(x.mathml || '')) weighPowers(x.tree, known, (p) => reasons.set(p.x, p.reason || ''));
}
/** What is never asked: stars, primes, signs, a transpose, x^{−1}, and the numbers of ℝ^n, 10^5 and e^x. */
function isOpenScript(x) {
  const high = highOf(x);
  if (!high || high.mark || !x.base) return false;
  const text = written(high).normalize('NFKC');
  // up to where an integral goes is no question
  if (x.base.large || /^[∑∏∐∫-∳⨌-⨜⋀-⋃⨀-⨆]$/u.test(x.base.text || '')) return false;
  return /[\p{L}\d]/u.test(text) && !/^[−-]/.test(text) && x.base.type !== 'mn' && !/^[ℝℂℚℤℕ𝔽]$/u.test(x.base.text || '') && !(plain(x.base) === 'e' && !lowOf(x));
}
/** Has a script told as a power, or as a label. */
function tellScript(x, answer) { highOf(x).upper = answer === 'label' ? true : undefined; delete highOf(x).isOfIndex; }
const toldAs = (x, answer) => { const own = copyOf(x); tellScript(own, answer); return speech(own); };
/** What one answer is likely to be right for: the same above several letters, γ^i and x^i; m^a and m^b are two questions. */
const familyOf = (x) => `^${written(highOf(x)).normalize('NFKC').replace(/^(\p{L})[+−-]\d+$/u, '$1')}`;
/** x^k and x^{k+1} are one notation, and so are x_1^2 and x_2^2. */
function scriptsIn(tree, add) {
  eachNode([tree], (x) => {
    if (!SCRIPTED.test(x.type) || !(x.answered || isOpenScript(x))) return;
    const words = speech(x);
    const isPower = / (?:squared|cubed)\b| to the (?!end)/.test(words);
    if (!isPower && !/ superscript /.test(words)) return;
    const reason = reasons.get(x);
    const high = highOf(x);
    const of = written(high).normalize('NFKC').replace(/^(\p{L})[+−-]\d+$/u, '$1');
    const isShown = high.upper === true;
    const basis = x.answered ? 'author' : isPower ? (SURE.has(reason) ? 'place' : reason || high.points >= LINE ? 'paper' : 'nothing') : isLabelByLook(high) ? 'place' : isShown ? 'paper' : 'nothing';
    // the bracket that ends x is a node of its own, or its base is the whole of it
    const isOfBracket = /[)\]}⟩|‖]$/.test(written(x.base));
    const base = isOfBracket ? '(…)' : written(x.base);
    const isWorthIt = basis === 'nothing' && !isOfBracket && high.points >= WORTH_ASKING;
    add({
      kind: 'script', isWorthIt, family: isWorthIt || x.answered ? familyOf(x) : '', key: `${keyOfScript(x) || `${base}^${of}`}${isPower ? '' : ' up'}`, notation: isOfBracket ? `(…)^${of.length > 1 ? `{${of}}` : of}` : written(x), readings: ['power', 'label'],
      // the chance of a power, by its points
      doubt: isWorthIt ? 1 / (1 + Math.exp(-high.points / 10)) : undefined,
      took: isPower ? 'power' : isShown || basis === 'place' ? 'label' : 'neither', basis, answer: x.answered,
      ask: () => ({ tex: isOfBracket ? '' : typedScript(x), now: words, options: ['power', 'label'].map((answer) => ({ answer, told: toldAs(x, answer) })) }),
    });
  });
}

// ---- signs
/**
 * Signs that mean several things: what each may be, in the words it is told
 * with; the words that only name it where nothing tells which; `tex`: how it is
 * typed; `shown`: the words an answer leaves alone, as the formula shows them;
 * `doubt`: the chance that it has a meaning where it is told by its name;
 * `isClear`: its name tells enough, "less than or similar to", to ask nothing.
 */
const SIGNS = [
  { signs: '|∣', tex: '|', readings: ['given', 'such that', 'divides', 'restricted to'], names: /^vertical bar$/, isLone: true, shown: /^(?:given|such that|restricted to|evaluated at)/ },
  { signs: '‖∥', tex: '\\|', readings: ['is parallel to', 'concatenated with', 'exactly divides'], names: /^(?:double vertical bar|parallel sign)$/, isLone: true },
  { signs: '∼~', tex: '\\sim', readings: ['is distributed as', 'is equivalent to', 'is asymptotically equal to', 'scales as', 'is similar to', 'is about'], names: /^tilde(?: sign)?$/ },
  { signs: '≃', tex: '\\simeq', readings: ['is approximately equal to', 'is equivalent to', 'is isomorphic to'], names: /^similar-or-equal sign$/ },
  { signs: '≅', tex: '\\cong', readings: ['is isomorphic to', 'is congruent to', 'is approximately equal to'], names: /^isomorphism sign$/ },
  { signs: '≡', tex: '\\equiv', readings: ['is identical to', 'is congruent to', 'is defined as', 'is equivalent to'], names: /^(?:is )?identical to$/, isClear: true },
  { signs: '≲⪅', tex: '\\lesssim', readings: ['is less than or about', 'is up to constants at most'], names: /^(?:is )?less than or (?:about|similar to)$/, isClear: true },
  { signs: '≳⪆', tex: '\\gtrsim', readings: ['is greater than or about', 'is up to constants at least'], names: /^(?:is )?greater than or (?:about|similar to)$/, isClear: true },
  { signs: '∗*', tex: '*', readings: ['times'], names: /^(?:star|asterisk)(?: sign)?$/, isBetween: true },
  { signs: '⋆', tex: '\\star', readings: ['times'], names: /^star(?: sign)?$/, isBetween: true },
  { signs: '∘', tex: '\\circ', readings: ['composed with', 'times'], names: /^circle(?: sign)?$/, doubt: 0.7 },
  { signs: '⊥⟂', tex: '\\perp', readings: ['is perpendicular to', 'is independent of'], names: /^perpendicular (?:sign|to)$/ },
  { signs: '∧⋀', tex: '\\wedge', readings: ['and', 'wedge', 'meet'], names: /^(?:big )?wedge$/ },
  { signs: '∨⋁', tex: '\\vee', readings: ['or', 'join'], names: /^(?:big )?vee$/ },
  { signs: '≺', tex: '\\prec', readings: ['precedes', 'is less preferred than'], names: /^curly /, isClear: true },
  { signs: '≻', tex: '\\succ', readings: ['succeeds', 'is preferred to'], names: /^curly /, isClear: true },
  { signs: '⪯≼', tex: '\\preceq', readings: ['precedes or equals'], names: /^curly /, isClear: true },
  { signs: '⪰≽', tex: '\\succeq', readings: ['succeeds or equals'], names: /^curly /, isClear: true },
  { signs: '#♯', tex: '\\#', readings: ['the number of'], names: /^(?:hash|sharp)$/, isBefore: true },
  { signs: '⇒⟹', tex: '\\Rightarrow', readings: ['implies', 'converges weakly to'], names: /^double arrow$/ },
  { signs: '⊕', tex: '\\oplus', readings: ['direct sum', 'exclusive or'], names: /^circled plus$/ },
  { signs: '⊗', tex: '\\otimes', readings: ['tensor'], names: /^circled times$/ },
  { signs: '≪', tex: '\\ll', readings: ['is much less than', 'is at most a constant times', 'is absolutely continuous with respect to'], names: /^much-/, isClear: true },
  { signs: '⊎⊔', tex: '\\sqcup', readings: ['disjoint union', 'join'], names: /^(?:union with|square union)/, isClear: true },
  { signs: '≍', tex: '\\asymp', readings: ['is of the same order as', 'is equivalent to'], names: /^asymptotic sign$/ },
];
const TYPED_SIGNS = new Map([...SIGNS.map((own) => [own.tex, own]), ...Object.entries({ '\\mid': '|', '\\vert': '|', '\\parallel': '‖', '\\Vert': '‖', '\\lessapprox': '≲', '\\gtrapprox': '≳', '\\ast': '∗', '\\land': '∧', '\\lor': '∨', '\\implies': '⇒', '\\Longrightarrow': '⇒', '\\uplus': '⊎', '#': '#', '\\thicksim': '∼', '\\bigwedge': '⋀', '\\bigvee': '⋁' }).map(([tex, sign]) => [tex, SIGNS.find(({ signs }) => signs.includes(sign))])]);
const kindOfSign = (text) => SIGNS.find(({ signs }) => signs.includes(text));
/** A bar that is no end of a pair: the only one between the brackets around it. */
function isLoneBar(kids, i) {
  const textAt = (n) => kids[n].text || kids[n].base?.text || '';
  const isBar = (n) => /^[|∣‖∥]$/.test(textAt(n));
  for (const [step, opens, closes] of [[-1, /^[)\]}⟩]$/, /^[([{⟨]$/], [1, /^[([{⟨]$/, /^[)\]}⟩]$/]]) {
    for (let [n, depth] = [i + step, 0]; n >= 0 && n < kids.length; n += step) {
      if (opens.test(textAt(n))) depth++; else if (closes.test(textAt(n)) && --depth < 0) break;
      if (!depth && isBar(n)) return false;
    }
  }
  return i > 0 && i < kids.length - 1;
}
/** What holds the sign at `i`: "braces", "angles", "call" where a name stands before the bracket, P(A | B), or nothing of the kind. */
function holderOf(kids, i) {
  for (let [n, depth] = [i - 1, 0]; n >= 0; n--) {
    const text = kids[n].text || kids[n].base?.text || '';
    if (/^[)\]}⟩]$/.test(text)) depth++;
    else if (/^[([{⟨]$/.test(text) && --depth < 0) return text === '{' ? 'braces' : text === '⟨' ? 'angles' : /^m(?:i|text|sub|sup|subsup|over)$/.test(kids[n - 1]?.type || '') ? 'call' : '';
  }
  return '';
}
/** Whether something stands at this side of a sign, and no bracket that holds the sign alone, (∗). */
const isThing = (k, inner) => !!k && (k.type !== 'mo' || (/^[()[\]{}|‖⟨⟩⌊⌋⌈⌉]$/.test(k.text || '') && !inner.test(k.text)));
/** Whether a sign joins it to something: no =, and no ∑ or min, whose bar or wedge is of another formula. */
const isJoined = (k, inner) => isThing(k, inner) ? !(k.large || k.base?.large || k.operator || k.base?.operator || /^[∑∏∐∫⋀⋁⋃⋂]$/.test(k.base?.text || '')) : /^[…⋯]$/.test(k?.text || '');
const isAmount = (k) => k?.type === 'mn' || (SCRIPTED.test(k?.type) && k.base?.type === 'mn');
/** Calls `visit` for each sign of these with the row it stands in, at most so many of a row: a bar looks along all of it. */
const WIDEST = 400;
function eachSign(tree, visit) {
  eachNode([tree], (x) => {
    if (!x.kids || x.kids.length > WIDEST) return;
    let kids = null;
    for (const k of x.kids) {
      const sign = k.type === 'mo' ? k : k.base?.type === 'mo' && SCRIPTED.test(k.type) ? k.base : null;
      const own = sign?.text && kindOfSign(sign.text);
      if (!own) continue;
      kids ||= x.kids.filter((y) => y.type !== 'mspace');
      const i = kids.indexOf(k);
      const between = isThing(kids[i - 1], /^[([{]$/) && isThing(kids[i + 1], /^[)\]}]$/);
      if ((own.isLone && (k !== sign || !isLoneBar(kids, i))) || (own.isBetween && !between)) continue;
      visit({ sign, own, kids, i, between, words: sign.said || speech({ type: 'mo', text: sign.text }) });
    }
  });
}
/** What stands at a side of a sign, to show it with: one thing, or f(x) whole where it is short. */
function sideOf(kids, i, step) {
  const textAt = (n) => kids[n]?.text || kids[n]?.base?.text || '';
  const [opens, closes] = step < 0 ? [/^[)\]}⟩]$/, /^[([{⟨]$/] : [/^[([{⟨]$/, /^[)\]}⟩]$/];
  const side = (to) => (step < 0 ? kids.slice(to, i) : kids.slice(i + 1, to + 1));
  let n = i + step;
  if (!kids[n]) return [];
  // the f before its bracket
  if (step > 0 && /^(?:mi|msub|msup|msubsup|mover)$/.test(kids[n].type) && opens.test(textAt(n + 1)) && kids[n + 1].type === 'mo') n++;
  if (!opens.test(textAt(n))) return side(n);
  for (let depth = 0; kids[n] && Math.abs(n - i) < 9; n += step) {
    if (opens.test(textAt(n))) depth++; else if (closes.test(textAt(n))) depth--;
    if (!depth) return side(step < 0 && /^(?:mi|msub|msup|msubsup|mover)$/.test(kids[n - 1]?.type) ? n - 1 : n);
  }
  return side(i + step);
}
function signsIn(tree, add) {
  eachSign(tree, ({ sign, own, kids, i, words }) => {
    // M ≳ 10^{10}: about so much
    const isOfAmount = /^[≲≳⪅⪆]$/.test(sign.text) && (isAmount(kids[i - 1]) || isAmount(kids[i + 1]));
    const isBare = !sign.isNamed && own.names.test(words);
    // a word the formula shows, P(A | B), is none to doubt
    const isShaky = !isBare && sign.doubt >= SHAKY && !own.shown?.test(words);
    const basis = sign.answered ? 'author' : isOfAmount ? 'place' : isBare || isShaky ? 'nothing' : 'paper';
    const beside = [...(own.isBefore ? [] : sideOf(kids, i, -1)), kids[i], ...sideOf(kids, i, 1)];
    const say = (said) => speech({ type: 'mrow', kids: beside.map((k) => { const y = copyOf(k); const it = y.type === 'mo' ? y : y.base; if (k === kids[i]) { it.said = said; } return y; }) });
    const isAlone = own.isBefore && !isThing(kids[i - 1], /^[([{]$/) && isThing(kids[i + 1], /^[)\]}]$/) && kids[i + 1].type !== 'mn';
    // ⟨m | q⟩ has its bar
    const isOfState = own.isLone && holderOf(kids, i) === 'angles';
    const isWorthIt = basis === 'nothing' && !own.isClear && !isOfState && (isAlone || (!own.isBefore && isJoined(kids[i - 1], /^[([{]$/) && isJoined(kids[i + 1], /^[)\]}]$/)));
    add({ kind: 'sign', isWorthIt, doubt: isWorthIt ? sign.doubt ?? own.doubt ?? UNKNOWN : undefined, harm: isShaky ? HARM.sense : undefined, key: `${own.signs} ${sign.answered ? '' : isBare ? '?' : isShaky ? `${words}?` : words}`, notation: [beside.slice(0, beside.indexOf(kids[i])), [kids[i]], beside.slice(beside.indexOf(kids[i]) + 1)].map((part) => part.map(written).join('')).filter(Boolean).join(' '), readings: own.readings, took: words, basis, answer: sign.answered, ask: () => ({ tex: own.tex, now: say(words), options: own.readings.map((answer) => ({ answer, told: say(answer) })) }) });
  });
}

// ---- names
const isLoneLetter = (k) => k?.type === 'mi' && !k.operator && !k.answered && /^[A-Za-z]$/.test(plain(k));
/** The runs of letters side by side in a row, in the same slanted face: [from, to], and whether the last of them carries a script. */
function runsIn(kids) {
  const runs = [];
  const faceOf = (k) => (k.type === 'mi' ? k : k.base).face;
  for (let i = 0; i < kids.length; i++) {
    if (!isLoneLetter(kids[i]) || kids[i].upright) continue;
    let to = i;
    while (isLoneLetter(kids[to + 1]) && !kids[to + 1].upright && faceOf(kids[to + 1]) === faceOf(kids[i])) to++;
    const next = kids[to + 1];
    if (SCRIPTED.test(next?.type) && isLoneLetter(next.base) && !next.base.upright && faceOf(next) === faceOf(kids[i])) to++;
    if (to > i) runs.push([i, to]);
    i = to;
  }
  return runs;
}
const nameOf = (kids, [from, to]) => kids.slice(from, to + 1).map((k) => letterOf(k.type === 'mi' ? k : k.base)).join('');
/** Letters side by side that may be one name, AGE: three capitals, or four small ones; no dxdy. `doubts`: the runs for which as much speaks as against, { doubt } by their letters; `isApart` where only what is told letter by letter is in doubt. */
function namesIn(tree, add, doubts) {
  eachNode([tree], (x) => {
    if (x.type === 'mi' && x.answered) add({ kind: 'name', key: x.text, notation: x.text, readings: ['name', 'product'], took: 'name', basis: 'author', answer: x.answered, ask: () => ({ tex: x.text, now: x.text, options: optionsOfName(x.text) }) });
    // told as a name by the points for it, and not by much
    const near = x.type === 'mi' && !x.answered && doubts.get(x.text);
    if (near && !near.isApart) add({ kind: 'name', isWorthIt: true, doubt: near.doubt, harm: HARM.sense, key: x.text, notation: x.text, readings: ['name', 'product'], took: 'name', basis: 'nothing', ask: () => ({ tex: x.text, now: x.text, options: optionsOfName(x.text) }) });
    for (const run of x.kids ? runsIn(x.kids) : []) {
      const name = nameOf(x.kids, run);
      const answer = x.kids[run[0]].product;
      if (answer || doubts.has(name) || (/^(?:[A-Z]{3,}|[A-Z]?[a-z]{4,})$/.test(name) && new Set(name).size > 1 && !/(?:d[A-Za-z]){2,}$/.test(name))) add({ kind: 'name', isWorthIt: !answer, doubt: doubts.get(name)?.doubt, key: name, notation: name, readings: ['name', 'product'], took: 'product', basis: answer ? 'author' : 'nothing', answer, ask: () => ({ tex: name, now: optionsOfName(name)[1].told, options: optionsOfName(name) }) });
    }
  });
}
/** A name told as one thing, taken apart into its letters: the last of them keeps what stands above and below it. */
function partName(x, own) {
  const last = SCRIPTED.test(x.type) ? { ...x } : null;
  const letters = [...(last ? x.base : x).text].map((text) => ({ type: 'mi', text, face: 'it', upright: false }));
  letters[0].product = own;
  if (last) letters.push({ ...last, base: letters.pop() });
  for (const key of Object.keys(x)) delete x[key];
  return Object.assign(x, { type: 'mrow', kids: letters });
}
const optionsOfName = (name) => [{ answer: 'name', told: name }, { answer: 'product', told: speech({ type: 'mrow', kids: [...name].map((text) => ({ type: 'mi', text, face: 'it', upright: false })) }) }];

// ---- answers
/** Words an author may have a sign told with: letters, digits and what stands between words, and nothing a formula or a file could take for more. */
const OWN_WORDS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ,.'’()-]*$/u;
/** The notations of an answer for several, "x^i, x^{k_1}": none has a comma outside its braces. */
function listedIn(typed) {
  const parts = [''];
  let depth = 0;
  for (const c of typed) {
    if (c === ',' && !depth) { parts.push(''); continue; }
    depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    parts[parts.length - 1] += c;
  }
  const all = parts.map((part) => part.trim());
  return all.every(Boolean) ? all : [typed];
}
/**
 * The answers of an author, [{ typed, answer, file, line }], by what they are
 * of; each with `wrong` where it is none. `writeOut`: with the author's own
 * commands written out.
 */
function readAnswers(answers, writeOut) {
  return answers.flatMap((own) => (own.typed.length > TYPED_ALL ? [own] : listedIn(own.typed).map((typed) => ({ ...own, typed, all: own.typed })))).map((own) => {
    const answer = own.answer.normalize('NFC').replace(/\s+/g, ' ');
    if (!own.typed || [...own.typed].length > TYPED || !answer || [...answer].length > ANSWER || !OWN_WORDS.test(answer)) return { ...own, wrong: 'words' };
    const asTyped = own.typed.replace(/^\$\s*|\s*\$$/g, '');
    const sign = TYPED_SIGNS.get(asTyped) || TYPED_SIGNS.get(writeOut(asTyped).trim());
    if (sign) return { ...own, answer, kind: 'sign', key: sign.signs, isOwn: !sign.readings.includes(answer) };
    const notation = notationOf(writeOut(asTyped).slice(0, 2000));
    if (!notation) return { ...own, wrong: 'notation' };
    return (notation.kind === 'script' ? /^(?:power|label)$/ : /^(?:name|product)$/).test(answer) ? { ...own, answer, ...notation } : { ...own, wrong: notation.kind };
  });
}
/** What ∧ is where ∨ has been answered for, and the other way round. */
const PAIRED = [['∧⋀', { or: 'and', join: 'meet' }, '∨⋁'], ['∨⋁', { and: 'or', meet: 'join' }, '∧⋀']];
/** The answers by their notation, the last of two for one. */
function byKey(answers) {
  // what is said of one notation beats what is said of several, wherever it stands
  const [joint, single] = [true, false].map((is) => answers.filter((own) => !own.wrong && (own.all !== own.typed) === is));
  const all = new Map([...joint, ...single].map((own) => [own.kind === 'sign' ? `sign ${own.key}` : own.key, own]));
  for (const [signs, words, others] of PAIRED) {
    const own = all.get(`sign ${others}`);
    if (own && !all.has(`sign ${signs}`) && Object.hasOwn(words, own.answer)) all.set(`sign ${signs}`, { ...own, key: signs, answer: words[own.answer], from: own });
  }
  return all;
}
/** A letter above that has a name of its own, the T of a transpose: the author may know it as something else. */
const isLetterWithName = (high) => !!high.mark && /^\p{L}$/u.test((high.text || '').normalize('NFKC'));
/** Tells the notations of a tree as the author says; whether any was there. */
function answer(tree, answers) {
  let isTold = false;
  const use = (own) => { own.isUsed = isTold = true; if (own.from) own.from.isUsed = true; };
  eachNode([tree], (x) => {
    const own = SCRIPTED.test(x.type) && highOf(x) && (!highOf(x).mark || isLetterWithName(highOf(x))) && answers.get(keyOfScript(x));
    if (own) { delete highOf(x).mark; tellScript(x, own.answer); x.answered = own; use(own); }
  });
  if ([...answers.keys()].some((key) => key.startsWith('sign '))) eachSign(tree, ({ sign, own: { signs, shown, isBefore, isLone, names }, kids, i, between, words }) => {
    const own = answers.get(`sign ${signs}`);
    if (!own) return;
    own.isMet = true;
    if (words === own.answer) { sign.answered = own; use(own); return; }
    // what the paper itself tells keeps it, unless it tells all of them, and the author means others
    if (own.isForOpen && !names.test(words)) return;
    // P(A | B), and ∼ 5: the formula shows what they are; a ⊕ may begin a line, and V^{∘2} is no product
    if (!(between || (isBefore && kids[i + 1]) || (!i && !isLone && !/^[∼~≲≳⪅⪆∗*⋆∘]$/.test(sign.text) && kids[1])) || shown?.test(words) || (/^[∼~≲≳⪅⪆]$/.test(sign.text) && (isAmount(kids[i - 1]) || isAmount(kids[i + 1])))) return;
    // and so do a bar in {x | x > 0} and one in P(A | B), which divide nothing, whatever else they are
    const holder = signs.includes('|') && !own.isOwn && holderOf(kids, i);
    if ((holder === 'braces' && own.answer !== 'such that') || (holder === 'call' && own.answer !== 'given')) return;
    sign.said = own.answer;
    sign.answered = own;
    sign.isOwnWords = own.isOwn;
    use(own);
  });
  if ([...answers.keys()].some((key) => key.startsWith('name '))) eachNode([tree], (x) => {
    // what was taken for a name, or is one: TOV
    const name = SCRIPTED.test(x.type) ? x.base : x;
    const ofName = name?.type === 'mi' && /^[A-Za-z]{2,}$/.test(name.text) && !name.answered && answers.get(keyOfName(name.text));
    if (ofName) {
      use(ofName);
      if (ofName.answer === 'name') name.answered = ofName; else partName(x, ofName);
      return;
    }
    if (!x.kids) return;
    // the row is made anew once, however many names it has
    const kids = [];
    let from = 0;
    for (const run of runsIn(x.kids)) {
      const own = answers.get(keyOfName(nameOf(x.kids, run)));
      if (!own) continue;
      use(own);
      if (own.answer === 'product') { x.kids[run[0]].product = own; continue; }
      const last = x.kids[run[1]];
      const name = { type: 'mi', text: nameOf(x.kids, run), upright: true, answered: own };
      while (from < run[0]) kids.push(x.kids[from++]);
      kids.push(last.type === 'mi' ? name : { ...last, base: name });
      from = run[1] + 1;
    }
    if (!kids.length) return;
    while (from < x.kids.length) kids.push(x.kids[from++]);
    x.kids = kids;
  });
  return isTold;
}
/** Marks the answers for signs of which some have no more than their name in these trees: they are for those. */
function findOpen(trees, answers) {
  const signs = new Map([...answers.values()].filter((own) => own.kind === 'sign').map((own) => [own.key, own]));
  if (signs.size) for (const tree of trees) eachSign(tree, ({ own: { signs: key, names }, words }) => { const own = signs.get(key); if (own && names.test(words)) own.isForOpen = true; });
}
/** What is to be said of answers that were of no use: twenty, and how many more there are. `fileOf`: the name of the file an answer stands in. */
function notesOnAnswers(answers, fileOf) {
  const shown = (text) => short(text.replace(/\p{C}/gu, ''));
  // what a lab shares is not all in one paper
  const unused = answers.filter((own) => !own.isUsed && !own.isLast && !(own.isShared && !own.wrong));
  const last = byKey(answers);
  const more = unused.slice(20);
  return [...unused.slice(0, 20), ...(more.length ? [{ ...more[0], more: more.length }] : []), ...answers.filter((own) => own.isLast)].map(({ wrong, isLast, isMet, kind, key, typed: notation, answer: words, file, line, more: count }) => {
    const own = `% !say ${shown(notation)}${words ? ` = ${shown(words)}` : ''}`;
    const later = !wrong && last.get(kind === 'sign' ? `sign ${key}` : key);
    const text = count ? `${count} more ${count > 1 ? 'answers are' : 'answer is'} of no use, the first of them here` : isLast ? 'There are too many answers: this one and those behind it are not read' : later && (later.line !== line || later.file !== file) ? `Another answer for the same notation counts, in line ${later.line}${later.file === file ? '' : ` of ${fileOf(later)}`}: ${own}` : isMet ? `Each place of this sign shows by itself what it means: ${own}` : !words && wrong ? `This answer is empty: ${own}` : wrong === 'words' ? `This answer is too long or no plain words: ${own}` : wrong === 'notation' ? `This answer is of a notation that is not known here: ${own}` : wrong === 'script' ? `This answer should be power or label: ${own}` : wrong === 'name' ? `This answer should be name or product: ${own}` : `This answer fits nothing in the paper: ${own}`;
    return { kind: 'answer', text, mend: 'Correct the comment line, or take it out', event: { file, line } };
  });
}

// ---- the list
/** All decisions for a paper, what is most worth a question first. `pageOf`, `placeOf`: the page of an element, and its file and line. `tables`: those whose head is in doubt, or told by the author, those of one `build` in one question; `doubts`: names near the line (source.js). */
function decisionsIn(doc, pageOf, placeOf, tables = [], doubts = new Map()) {
  const all = new Map();
  each(doc, (x) => {
    if (x.role !== 'Formula' || !x.tree) return;
    const add = (entry) => {
      const name = `${entry.kind} ${entry.key}`;
      const own = all.get(name);
      if (!own) { all.set(name, { ...entry, notation: short(entry.notation), times: 1, worth: entry.isWorthIt ? 1 : 0, isDisplayed: !!x.display, page: pageOf(x), ...placeOf(x) }); return; }
      own.times++;
      // the doubt of several places is their mean
      if (entry.isWorthIt && own.worth && entry.doubt !== undefined) own.doubt += (entry.doubt - own.doubt) / (own.worth + 1);
      // the first place worth a question is the one it is shown with
      if (entry.isWorthIt && !own.worth++) Object.assign(own, entry, { notation: short(entry.notation), basis: own.basis, page: pageOf(x), ...placeOf(x) });
      own.isDisplayed ||= !!x.display;
      if (DOUBT[entry.basis] < DOUBT[own.basis]) own.basis = entry.basis;
    };
    scriptsIn(x.tree, add);
    signsIn(x.tree, add);
    namesIn(x.tree, add, doubts);
  });
  for (const { element, times: size = 1, doubt = 1, now = 'none', options, said, build } of tables) {
    all.set(`table ${all.size}`, { kind: 'table', worth: size, family: build ? `table ${build}` : '', notation: '', readings: options.map((own) => own.answer), took: now, basis: said ? 'author' : 'nothing', answer: said, doubt, size, times: 1, isDisplayed: true, page: pageOf(element), ...placeOf(element), ask: () => ({ comment: '% !header', now, options }) });
  }
  // a table counts by what its head is said with
  const weight = (x) => (x.size ?? x.times) * (x.doubt ?? 1) * DOUBT[x.basis];
  const sorted = [...all.values()].sort((a, b) => weight(b) - weight(a) || b.times - a.times);
  // what the author has answered is never cut off
  const room = MOST - Math.min(MOST, sorted.filter((x) => x.basis === 'author').length);
  let others = 0;
  return sorted.filter((x) => x.basis === 'author' || ++others <= room);
}
/** Each with those that one answer is likely to be right for, the most frequent first. */
function inFamilies(decisions) {
  const groups = new Map();
  for (const x of decisions) groups.set(x.family || x, [...(groups.get(x.family || x) || []), x]);
  return [...groups.values()].map((members) => members.sort((a, b) => b.worth - a.worth));
}
/**
 * The questions among these for the author, and how many more there are: what
 * rests on nothing, and where an answer would change what is heard, by one order
 * for all kinds. An entry may say `doubt`, the chance that it is told wrongly,
 * and `harm`, what that costs: names.js, sure.js and raised.js know it. Of the first
 * ones few are about tables. Behind them
 * what has been answered, one entry for a comment. `tell`: words in the
 * language of the paper; `fileOf`: the name of the file an answer stands in.
 */
function questionsOf(decisions, tell, fileOf) {
  const asked = (x) => {
    const { options, now, ...own } = x.ask();
    if (own.tex === '') return null;
    // the options of a table are sentences about it, and not what it sounds like
    const sound = x.kind === 'table' ? (words) => words : tell;
    return { kind: x.kind, ...own, notation: x.notation, file: x.file, line: x.line, page: x.page, times: x.times, now: sound(now), options: options.map((o) => ({ ...o, told: sound(o.told) })) };
  };
  const together = (members) => {
    const all = members.map(asked).filter(Boolean);
    if (!all.length) return null;
    const own = { ...all[0], times: 0 };
    let tex = '';
    for (const x of all) {
      if (tex && `${tex}, ${x.tex}`.length > ASKED) continue;
      if (x.tex) tex = tex ? `${tex}, ${x.tex}` : x.tex;
      own.times += x.times;
      if (x !== all[0] && x.notation) own.notation += `, ${x.notation}`;
    }
    // a table has its comment above it: the same one for each of a build
    const also = own.kind === 'table' ? all.slice(1).filter((x) => x.file && x.line).map(({ file, line }) => ({ file, line })) : [];
    return { ...own, ...(tex && { tex }), ...(also.length && { also }) };
  };
  const sumOf = (members) => members.reduce((sum, x) => sum + x.worth, 0);
  const wrongIn = (members) => members.reduce((sum, x) => sum + x.worth * (x.doubt ?? UNKNOWN), 0);
  const isFrequent = (members) => (members[0].kind === 'name' && members[0].doubt ? wrongIn(members) >= WRONG_NAMES : members[0].kind === 'script' ? sumOf(members) >= SCRIPTS : sumOf(members) > 1 || members[0].isDisplayed);
  // one order for all kinds: how often it is heard, how likely the telling is wrong, and what that costs
  const harmOf = (x) => x.harm ?? HARM[x.kind === 'table' ? 'sense' : 'clumsy'];
  const weight = (members) => members.reduce((sum, x) => sum + x.worth * (x.doubt ?? UNKNOWN) * harmOf(x), 0);
  const isPaired = ([x]) => x.kind === 'sign' && PAIRED.some(([signs, , others]) => x.key.startsWith(signs) && decisions.some((y) => y !== x && y.worth && y.key?.startsWith(others) && (y.worth > x.worth || (y.worth === x.worth && signs === '∨⋁'))));
  // one answer for a sign: it is for the places that have its name only, where there are any
  const isBehind = ([x]) => x.kind === 'sign' && !x.key.endsWith(' ?') && decisions.some((y) => y !== x && y.kind === 'sign' && y.key.split(' ')[0] === x.key.split(' ')[0] && (y.basis === 'author' || (y.worth && (y.key.endsWith(' ?') || y.worth > x.worth || (y.worth === x.worth && y.key < x.key)))));
  // what did not fit into a question is no second one
  const settled = new Set(decisions.filter((x) => x.basis === 'author' && x.answer.all?.includes(',')).map((x) => x.family).filter(Boolean));
  const open = inFamilies(decisions.filter((x) => x.basis === 'nothing' && x.worth)).filter((x) => isFrequent(x) && !isPaired(x) && !isBehind(x) && !x.some((y) => settled.has(y.family))).sort((a, b) => weight(b) - weight(a)).map(together).filter(Boolean);
  const tables = open.filter((x) => x.kind === 'table');
  const first = open.filter((x) => x.kind !== 'table' || tables.indexOf(x) < TABLES_SHOWN).slice(0, SHOWN);
  const ask = [...first, ...open.filter((x) => !first.includes(x))].slice(0, QUESTIONS);
  const answered = new Map();
  for (const x of decisions) {
    if (x.basis !== 'author') continue;
    const comment = x.kind === 'table' && x.family ? `${x.family}\n${x.answer.answer}` : `${x.answer.file} ${x.answer.line}`;
    answered.set(comment, [...(answered.get(comment) || []), x]);
  }
  const answers = [...answered.values()].slice(0, ANSWERED).map((all) => {
    // the ∨ that is "or" as ∧ is "and" has no comment of its own
    const own = all.filter((x) => !x.answer.from);
    const members = own.length ? own : all;
    const entry = together(members);
    const { answer, line, all: whole, typed } = members[0].answer;
    const also = entry?.also && members.slice(1).map((x) => ({ file: fileOf(x.answer), line: x.answer.line }));
    return entry && { ...entry, answer, said: { file: fileOf(members[0].answer), line, tex: whole || typed, ...(also && { also }) } };
  }).filter(Boolean);
  return { ask: [...ask, ...answers], more: open.length - ask.length };
}
/** The list as it stands in the report. */
const listed = (decisions) => decisions.map(({ kind, notation, readings, took, basis, times, page }) => ({ kind, notation, readings, took, basis, times, page }));

module.exports = { answer, byKey, decisionsIn, findOpen, listed, notesOnAnswers, noteReasons, questionsOf, readAnswers };
