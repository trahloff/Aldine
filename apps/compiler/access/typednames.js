'use strict';
/**
 * Words, units and short names that an author typed as letters of a formula, where the
 * form itself or one word of the text leaves no doubt: $et$ $al.$, 7 GeV/$fm^3$, 95\%CL.
 */

/** Short forms that are never letters side by side. */
const SHORT_FORMS = /^(?:ibid|etc|usw|const|resp|viz)$/;
/** Names with what the text calls them. */
const CALLED = { BR: /^(?:branching|verzweigung|embranchement)/, CL: /^(?:confidence|konfidenz|confiance|confianza)/, CFL: /^(?:courant|friedrichs)$/, Lim: /^(?:limits?|limites?|grenzwert)$/ };
/** Functions, which nobody types as letters before a bracket but for themselves. */
const FUNCTIONS = /^(?:exp|sinh|cosh|tanh|sign|span|Lim|rank|Span|Sign|Rank|Exp)$/;

/** Names as [run, why, place]: `place` as in names.js. `formulas` are the bare formulas, `typed` all of them with their commands, `whole` the files with their references. */
function typedNames({ runs, below, called, scripted, names, typed, texts, words, formulas, whole }) {
  const found = [];
  const has = (run) => runs.has(run) && !names.has(run);
  const speaks = (is) => [...words.keys()].some((w) => is.test(w));
  const isOnlyBelow = (run) => below.get(run) === runs.get(run);
  const inFormulas = (run) => formulas.filter((f) => new RegExp(`(?<![A-Za-z])${run}(?![A-Za-z])`).test(f));
  for (const run of runs.keys()) if (SHORT_FORMS.test(run) && has(run)) found.push([run, 'given', false]);
  // $et$ $al.$ and $et~ al$: each formula with one of them has nothing else, in the references or before them
  const isLatin = (run) => inFormulas(run).every((f) => /^[\s$()~.,]*(?:et[\s~.]*)?(?:al[\s~.]*)?[$()\s~.,]*$/.test(f));
  if (whole.some((text) => /\$\s*et[\s~.]*(?:\$[\s~]*\$)?[\s~]*al[\s~.]*\$/.test(text)) && isLatin('et') && isLatin('al') && !whole.some((text) => /(?<!et[\s.~]{0,3}\$[\s~]{0,3})\$\s*al[\s.~]*\$/.test(text))) for (const run of ['et', 'al']) if (!names.has(run)) found.push([run, 'given', false]);
  for (const [run, is] of Object.entries(CALLED)) if (has(run) && !is.source.startsWith('^(?:limit') && (called.has(run) || scripted.has(run) || new RegExp(`(?:^|[^A-Za-z\\\\])${run}(?![A-Za-z])`).test(typed)) && speaks(is)) found.push([run, 'called', false]);
  for (const run of runs.keys()) if (FUNCTIONS.test(run) && has(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*(?:_\\s*(?:\\w|\\{[^{}]*\\})\\s*)?(?:\\\\left\\s*)?(?:\\(|\\\\\\{|\\[)`).test(typed)) found.push([run, 'called', false]);
  if (has('Lim') && (scripted.has('Lim') || called.has('Lim')) && speaks(CALLED.Lim)) found.push(['Lim', 'called', false]);
  // 95\%CL, and the CFL number
  if (has('CL') && /%\s*CL(?![A-Za-z])/.test(formulas.join('\n') + typed)) found.push(['CL', 'called', false]);
  if (has('CFL') && texts.some((text) => /(?<![A-Za-z])CFL\s*\$?[\s~-]+(?:numb|cond|constr|restr)/.test(text))) found.push(['CFL', 'called', false]);
  // GSp(V) is never G times S times p, and GL_n stands beside SL_n
  if (has('GSp')) found.push(['GSp', 'group', false]);
  if (has('GL') && ['SL', 'SO', 'SU', 'Sp', 'PGL'].some((o) => names.has(o)) && /(?<![A-Za-z\\])GL\s*(?:_\s*(?:\{\s*)?(?:\\infty|[1-9nNmdrkp])|\()/.test(typed)) found.push(['GL', 'group', false]);
  // (id \otimes \kappa), 1 = id
  if (has('id') && speaks(/^identi/) && /[(=,]\s*id\s*(?:\\(?:otimes|ot|circ|times|oplus)(?![A-Za-z])|[),])|\\(?:otimes|ot|circ|oplus)\s+id\s*[),]/.test(typed)) found.push(['id', 'called', 'words']);
  // N^{id} beside N^{Id}, or of a component of the identity
  for (const run of ['id', 'Id']) if (has(run) && new RegExp(`[_^]\\s*\\{\\s*${run}\\s*\\}`).test(typed) && (run === 'Id' || (!/(?<![A-Za-z\\]|[_^]\s*\{\s*)id(?![A-Za-z])/.test(typed) && (runs.has('Id') || speaks(/^identit/)))) && !/(?<![A-Za-z\\])e\s*\^\s*\{\s*id\s*\}/.test(typed)) found.push([run, 'label', 'index']);
  // E_{th} of what is thermal, or of a threshold: below alone, for x^{th} is the end of a number
  if (below.has('th') && !names.has('th') && speaks(/^(?:thermal|threshold)/) && /_\s*\{\s*th\s*\}/.test(typed) && !/_\s*\{\s*(?:ht|[a-z]h|t[a-z])\s*\}/.test(typed.replace(/_\s*\{\s*th\s*\}/g, ''))) found.push(['th', 'label', 'index']);
  // \Delta_{el} of the electrons, where nothing else below has an e or an l
  const beginning = (is) => [...words].filter(([w]) => is.test(w)).reduce((n, [, m]) => n + m, 0);
  if (has('el') && isOnlyBelow('el') && beginning(/^(?:electron|elastic|elektron|electric|elastisch)/) > 3 && (beginning(/^electron/) > 15 || ![...below.keys()].some((o) => o !== 'el' && o.length === 2 && /[el]/.test(o) && !names.has(o)))) found.push(['el', 'label', 'index']);
  // v_{up} and v_{lo}
  if (below.has('up') && below.has('lo')) for (const run of ['up', 'lo']) if (!names.has(run)) found.push([run, 'label', 'index']);
  // $\nu qc$ of \nu qc(X): behind the same Greek letter each time
  for (const [run, n] of runs) if (/^[a-z]{2,3}$/.test(run) && n > 2 && !/^d/.test(run) && (called.has(run) || names.has(run))) {
    const fronts = [...typed.matchAll(new RegExp(`(\\\\[A-Za-z]+|[^\\s\\\\])\\s*${run}(?![A-Za-z])`, 'g'))].map((m) => m[1]);
    const isGreek = (f) => /^\\(?:alpha|beta|gamma|delta|lambda|mu|nu|pi|rho|sigma|tau|phi|psi|omega)$/.test(f);
    const greek = fronts.find(isGreek);
    // or behind no letter at all, qc(X)
    if (greek && 5 * fronts.filter((f) => f === greek).length >= 3 * fronts.length && !fronts.some((f) => f !== greek && (isGreek(f) || /^[A-Za-z\d]$/.test(f))) && called.get(run) > 0) found.push([run, 'called', false]);
  }
  // 7 GeV/$fm^{3}$
  if (has('fm') && texts.some((text) => /[kMG]eV\s*(?:\})?\s*\/\s*\$?\s*(?:\\[,;]|~)?\s*fm(?![a-z])/.test(text))) found.push(['fm', 'given', false]);
  return found;
}

const isScripted = (x) => /^m(?:sub|sup|subsup)$/.test(x?.type);
const isGap = (x) => x?.type === 'mspace' || (x?.type === 'mtext' && !x.text.trim());

/** Whether what stands before the item `i` is a number, or one with a second in brackets: 10 (17) MeV. */
function isBehindNumber(list, i) {
  const before = list.slice(0, i).filter((x) => !isGap(x));
  const last = before.at(-1);
  if (last?.type === 'mrow' && last.fenced) return before.at(-2)?.type === 'mn' && last.kids.slice(1, -1).every((x) => x.type === 'mn');
  if (last?.type === 'mtext' && /^\(\d+(?:\.\d+)?\)$/.test(last.text)) return before.at(-2)?.type === 'mn';
  return last?.type === 'mn' || (last?.text === ')' && before.at(-2)?.type === 'mn' && before.at(-3)?.text === '(' && before.at(-4)?.type === 'mn');
}

/** Elements of two letters that no product of a capital and a small letter in a formula of them is. */
const ELEMENT = /^(?:A[cglrstu]|B[aeir]|C[adelorsu]|D[y]|E[ru]|F[er]|G[ade]|H[efgo]|I[nr]|Kr|L[aiu]|M[gno]|N[abdi]|Os|P[abdrtu]|R[behu]|S[bceimnr]|T[abehilm]|Xe|Yb|Z[nr])$/;
const ONE_LETTER = /^[BCFHIKNOPSUVWY]$/;

/**
 * CeNi_{5-x}Pd_x in italics: a formula of elements and nothing else, where a product would
 * have a small letter behind each capital by chance. Two elements of two letters, or one
 * with an O, an H or the like, and a number below one of them.
 */
function joinElements(out, letter) {
  const core = (x) => letter(x) || (x?.type === 'msub' && letter(x.base)) || '';
  const end = out.findLastIndex((x) => !isGap(x) && !/^[.,;]$/.test(x.text || '')) + 1;
  if (end < 2 || end > 24 || !out.slice(0, end).every(core)) return;
  const found = [];
  for (let i = 0; i < end; i++) {
    const [one, next] = [core(out[i]), out[i + 1]];
    if (!/^[A-Z]$/.test(one)) return;
    if (letter(out[i]) && i + 1 < end && /^[a-z]$/.test(core(next))) {
      if (!ELEMENT.test(one + core(next))) return;
      found.push({ i, n: 2, name: one + core(next), owner: next });
      i++;
    } else if (ONE_LETTER.test(one)) found.push({ i, n: 1, name: one, owner: out[i] });
    else return;
  }
  const long = found.filter((e) => e.n === 2);
  const isAmount = (x) => x?.type === 'mn' || /^[xyδ]$/u.test(x?.text?.normalize('NFKC') || '') || (x?.type === 'mrow' && x.kids.some((k) => k.type === 'mn') && x.kids.every((k) => k.type === 'mn' || /^[xyzδ+−.]$/u.test(k.text?.normalize('NFKC') || '')));
  const below = found.filter((e) => isScripted(e.owner)).map((e) => e.owner.script);
  if (!below.length || !below.every(isAmount) || !below.some((x) => x.type !== 'mi') || !(long.length > 1 || (long.length && found.some((e) => /^[OHNFS]$/.test(e.name))))) return;
  for (const { i, n, name, owner } of found.reverse()) {
    const whole = { type: 'mi', text: name, upright: true };
    if (isScripted(owner)) owner.base = whole;
    out.splice(i, n, isScripted(owner) ? owner : whole);
  }
}

/** What follows a number with a hyphen: 24-plets, a 12-fold cover. */
const MANY = /^(?:plets?|folds?|dim|dimensional|points?|body|loops?|forms?|bits?|qubits?|cells?|ary|tuples?|regular|partite|connected|manifolds?)$/;
const ABBREVIATED = /^(?:const|etc|usw|resp|al|ibid|cit|loc)$/;
/** Words below a letter that are a number there, \dim V and max - 1. */
const OF_VALUES = /^(?:max|min|sup|inf|dim|codim|deg|rank|rk|log|ln|exp|sin|cos|tan|det|tr|Tr|ord|len|size|card|id|mod)$/;
/** Words of algebra that stand behind a ring with a hyphen, R-\mathrm{mod}. */
const OF_RING = /^(?:(?:bi|co|gr|dg)?[mM]od(?:ules?)?|comod|bimod|Alg|alg|Rep|rep|proj|Proj|Set|Sets|Cat|Vect)$/;

/** The hyphens and the full stops of words typed in a formula, which are no minus and no sign. */
function joinTypedForms(out, { letter, inScript, hasWord }) {
  const isWord = (x) => /^m(?:i|text)$/.test(x?.type) && (x.upright || x.type === 'mtext') && /^[A-Za-z]{2,}$/.test(x.text);
  const isMinus = (x) => x?.type === 'mo' && /^[−-]$/.test(x.text || '') && !x.said;
  for (let i = 1; i + 1 < out.length; i++) {
    if (!isMinus(out[i])) continue;
    const before = out[i - 1];
    let run = '';
    while (letter(out[i + 1 + run.length])) run += letter(out[i + 1 + run.length]);
    const word = run || (isWord(out[i + 1]) ? out[i + 1].text : '');
    const end = i + 1 + (run.length || 1);
    const isWhole = !out.slice(0, i - 1).some((x) => !isGap(x)) && !out.slice(end).some((x) => !isGap(x) && !/^[.,;]$/.test(x.text || ''));
    if (before.type === 'mn' && isWhole && (MANY.test(word) || (word.length > 3 && hasWord(word)))) { out.splice(i - 1, end - i + 1, { type: 'mtext', text: `${before.text}-${word}` }); continue; }
    if (run) continue;
    if (!isScripted(out[i + 1]) && isWord(out[i + 1]) && OF_RING.test(word) && before.type !== 'mn' && !isMinus(before) && out[i + 2]?.text !== '(' && !out[i + 2]?.fenced) { out[i].said = 'dash'; continue; }
    // T_{s-qr} of the surface of QR, and F_{in-out}
    if (!inScript || !isWord(out[i + 1]) || OF_VALUES.test(word) || out[i + 2]?.text === '(' || out[i + 2]?.fenced) continue;
    const [first] = [letter(before) || (isWord(before) ? before.text : '')];
    if (first && (first.length > 1 ? !OF_VALUES.test(first) : !/^[i-np-rtx-z]$/.test(first))) out[i].said = 'dash';
  }
  // (const.) and + etc.
  for (let i = 0; i + 1 < out.length; i++) if (isWord(out[i]) && ABBREVIATED.test(out[i].text) && out[i + 1].text === '.') out.splice(i, 2, { type: 'mtext', text: `${out[i].text}.` });
}

/** A unit of three letters with another one below its stroke, all of a formula behind a number of the text: 5 $mol/h$. */
function startsUnit(run, [stroke, letter, ...more]) { return /^(?:m?rad|mol)$/.test(run) && stroke?.text === '/' && /^[smhgLl]$/.test(letter?.text?.normalize('NFKC') || letter?.base?.text?.normalize('NFKC') || '') && !more.some((x) => !isGap(x) && !/^[.,;]$/.test(x.text || '')); }

const MEASURE = /^(?:[munpckM]?m|[munpk]?g|[munp]?s|sec|min|hrs?|h|days?|years?|yrs?|[mkMGT]?W|[mkM]?[VAJN]|[mkMG]?eV|[kMG]?Hz|[kMGh]?Pa|K|m?Jy|mol|rad|sr|erg|dyn|bar|atm|[mk]?pc|[mk]?L|ml)$/;
const isBetweenUnits = (x) => x?.type === 'mo' && /^[/.·⋅]$/.test(x.text || '');
/** An amount before a unit: 40, and 10^{-4}. */
const isNumber = (x) => x?.type === 'mn' || (isScripted(x) && x.base?.type === 'mn');

/** The units from `i` on, kg.mm^{-3}: [{ i, n, name, owner }], or none; two of them, or one that begins with a stroke, and one of two letters among them. */
function unitsFrom(list, i, letter) {
  const found = [];
  let k = i;
  for (;;) {
    while (isGap(list[k])) k++;
    const at = k;
    let name = '';
    while (letter(list[k])) name += letter(list[k++]);
    const last = isScripted(list[k]) && list[k].type === 'msup' && letter(list[k].base) ? list[k] : null;
    if (last) { name += letter(last.base); k++; }
    else if (!name && list[k]?.type === 'mi' && list[k].upright) name = list[k++].text;
    if (!MEASURE.test(name) || (last && !/^[−-]?\d$/.test((last.script.text || last.script.kids?.map((x) => x.text).join('') || '')))) return [];
    found.push({ i: at, n: k - at, name, owner: last });
    while (isGap(list[k])) k++;
    if (!isBetweenUnits(list[k])) break;
    if (list[k].text === '.' && !list.slice(k + 1).some((x) => !isGap(x))) break;
    k++;
  }
  const next = list[k];
  if (next && !(next.type === 'mo' && /^[,;.)\]=]$/.test(next.text || ''))) return [];
  return found.length > 1 && found.some((u) => u.name.length > 1) ? found : [];
}

/** Makes units of letters typed in italics: 40 kg/mm^2, \frac{km^3}{min}. */
function joinUnits(out, letter) {
  const join = (list, units) => {
    for (const { i, n, name, owner } of units.slice().reverse()) {
      const whole = { type: 'mi', text: name, upright: true };
      if (owner) owner.base = whole;
      list.splice(i, n, owner || whole);
    }
    for (const x of list) if (x.type === 'mo' && x.text === '.' && list[list.indexOf(x) + 1]?.upright !== undefined || (x.type === 'mo' && x.text === '.' && isScripted(list[list.indexOf(x) + 1]))) x.said = 'dot';
  };
  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (x.type === 'mfrac') {
      const sides = [x.top, x.bottom].map((y) => (y?.type === 'mrow' ? y.kids : [y]));
      const both = unitsFrom([...sides[0], { type: 'mo', text: '/' }, ...sides[1]], 0, letter);
      if (both.length < 2) continue;
      const n = sides[0].length + 1;
      join(sides[0], both.filter((u) => u.i < n));
      join(sides[1], both.filter((u) => u.i >= n).map((u) => ({ ...u, i: u.i - n })));
      if (x.top.type !== 'mrow') [x.top] = sides[0];
      if (x.bottom.type !== 'mrow') [x.bottom] = sides[1];
      continue;
    }
    const before = out.slice(0, i).findLast((y) => !isGap(y));
    if ((before && !isNumber(before)) || !(letter(x) || (isScripted(x) && letter(x.base)))) continue;
    const units = unitsFrom(out, i, letter);
    if (units.length) { join(out, units); i += units.length; }
  }
}

/** 88 μ Jy and 31 μ{\rm m}: one unit. */
function joinMicroUnits(out, letter, isMicro) {
  for (let i = 0; i + 1 < out.length; i++) {
    if (out[i].type !== 'mi' || !/^[μµ]$/.test(out[i].text)) continue;
    let k = i + 1;
    while (isGap(out[k])) k++;
    const owner = isScripted(out[k]) ? out[k] : null;
    const unit = owner ? owner.base : out[k];
    const isCounted = isNumber(out.slice(0, i).findLast((y) => !isGap(y)));
    if (unit?.type === 'mi' && unit.upright && k === i + 1 && !unit.parted && isMicro(unit.text) && (isCounted || !i)) { unit.text = `µ${unit.text}`; out.splice(i, 1); continue; }
    let run = '';
    while (letter(out[k + run.length])) run += letter(out[k + run.length]);
    if (isCounted && run.length > 1 && isMicro(run)) out.splice(i, k - i + run.length, { type: 'mi', text: `µ${run}`, upright: true });
  }
}

module.exports = { joinMicroUnits, joinUnits, startsUnit, isBehindNumber, joinElements, joinTypedForms, typedNames };
