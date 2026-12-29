'use strict';
/**
 * The words of a formula nobody typesets, as one in \Description or in
 * alt={…}: TeX tells nothing of it, so it is read as the author typed it.
 */
const { interpret } = require('./meaning.js');
const { speech } = require('./speech.js');

const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const LETTERS = { ell: 'ℓ', infty: '∞', partial: '∂', nabla: '∇', emptyset: '∅' };
const RELATIONS = { approx: '≈', sim: '∼', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', equiv: '≡', propto: '∝', in: '∈', subset: '⊂', to: '→', rightarrow: '→', ll: '≪', gg: '≫' };
const OPERATORS = { times: '×', cdot: '⋅', pm: '±', mp: '∓', cup: '∪', cap: '∩' };
const FUNCTIONS = /^(log|ln|exp|sin|cos|tan|max|min|sup|inf|lim|det|dim)$/;
const LARGE = { sum: '∑', prod: '∏', int: '∫' };
const ACCENTS = { bar: '¯', overline: '¯', hat: '^', widehat: '^', tilde: '˜', widetilde: '˜', vec: '→', dot: '˙', ddot: '¨' };
const ROMAN = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'];
const from = (code) => ROMAN.map((_, i) => String.fromCodePoint(code + i));
const FACES = { mathcal: [...'𝒜ℬ𝒞𝒟ℰℱ𝒢ℋℐ𝒥𝒦ℒℳ𝒩𝒪𝒫𝒬ℛ𝒮𝒯𝒰𝒱𝒲𝒳𝒴𝒵'], mathbb: [...'𝔸𝔹ℂ𝔻𝔼𝔽𝔾ℍ𝕀𝕁𝕂𝕃𝕄ℕ𝕆ℙℚℝ𝕊𝕋𝕌𝕍𝕎𝕏𝕐ℤ'], mathbf: from(0x1d400), boldsymbol: from(0x1d468), bm: from(0x1d468) };
const SPACES = /^(?:[,;:! ]|quad|qquad|left|right|displaystyle)$/;

const row = (kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids });

/** The tree of `tex` as mathlist.js makes it; null where it has a command that is not known here. */
function treeOf(tex) {
  const tokens = tex.match(/\\(?:[A-Za-z]+|.)|\d+(?:,\d{3}(?!\d))*(?:\.\d+)?|\.\d+|\s+|./gsu) || [];
  let at = 0;
  let isKnown = true;
  const skip = () => { while (/^\s+$/.test(tokens[at] || '')) at++; };
  const words = () => {
    skip();
    if (tokens[at] !== '{') { isKnown = false; return ''; }
    let text = '';
    for (at++; at < tokens.length && tokens[at] !== '}'; at++) { if (/^[\\{$]/.test(tokens[at])) isKnown = false; text += tokens[at]; }
    at++;
    return text;
  };
  const argument = () => {
    skip();
    if (tokens[at] !== '{') return one() || { type: 'mrow', kids: [] };
    at++;
    return row(list('}'));
  };
  /** The next thing without its scripts; null for a space or nothing. */
  const one = () => {
    const t = tokens[at++];
    if (t === undefined || /^\s+$/.test(t) || t === '~') return null;
    if (/^[\d.]/.test(t) && /\d/.test(t)) return { type: 'mn', text: t };
    if (/^\p{L}$/u.test(t)) return { type: 'mi', text: t, upright: false, face: 'it' };
    if (t === '{') return row(list('}'));
    if (/^[([]$/.test(t)) return { type: 'mo', text: t, role: 'open' };
    if (/^[)\]]$/.test(t)) return { type: 'mo', text: t, role: 'close' };
    if (/^[=<>≈≤≥∼→]$/.test(t)) return { type: 'mo', text: t, role: 'rel' };
    if (/^[-+*]$/.test(t)) return { type: 'mo', text: { '-': '−', '*': '∗' }[t] || t, role: 'bin' };
    if (/^[,;]$/.test(t)) return { type: 'mo', text: t, role: 'punct' };
    if (/^[/|:!.%±×°]$/.test(t)) return { type: 'mo', text: t };
    const name = t.slice(1);
    if (t[0] !== '\\' || !name) { isKnown = false; return null; }
    if (SPACES.test(name)) return null;
    if (/^[%&#]$/.test(name)) return { type: 'mo', text: name };
    if (/^[{}]$/.test(name)) return { type: 'mo', text: name, role: name === '{' ? 'open' : 'close' };
    if (GREEK[name]) return { type: 'mi', text: GREEK[name], upright: false, face: 'it' };
    if (LETTERS[name]) return { type: 'mi', text: LETTERS[name], upright: true };
    if (RELATIONS[name]) return { type: 'mo', text: RELATIONS[name], role: 'rel' };
    if (OPERATORS[name]) return { type: 'mo', text: OPERATORS[name], role: 'bin' };
    if (FUNCTIONS.test(name)) return { type: 'mi', text: name, upright: true, operator: true };
    if (/^(text|textrm|mathrm|operatorname|mbox)$/.test(name)) return { type: 'mtext', text: words() };
    if (FACES[name]) {
      const x = argument();
      if (x.type === 'mn') return x;
      const letter = x.type === 'mi' && FACES[name][ROMAN.indexOf(x.text)];
      if (!letter) { isKnown = false; return null; }
      return { ...x, text: letter };
    }
    if (ACCENTS[name]) return { type: 'mover', accent: true, base: argument(), script: { type: 'mo', text: ACCENTS[name], accent: true } };
    if (LARGE[name]) return { type: 'mo', text: LARGE[name], role: 'op', large: true };
    if (/^[dt]?frac$/.test(name)) return { type: 'mfrac', bar: true, top: argument(), bottom: argument() };
    if (name === 'sqrt' && tokens[at] !== '[') return { type: 'msqrt', base: argument() };
    isKnown = false;
    return null;
  };
  const list = (end) => {
    const out = [];
    while (at < tokens.length && tokens[at] !== end) {
      if (/^[\^_]$/.test(tokens[at])) {
        const isUp = tokens[at++] === '^';
        const script = argument();
        const last = out.pop() || { type: 'mrow', kids: [] };
        if (isUp && last.type === 'msub') out.push({ type: 'msubsup', base: last.base, low: last.script, high: script });
        else if (!isUp && last.type === 'msup') out.push({ type: 'msubsup', base: last.base, low: script, high: last.script });
        else out.push({ type: isUp ? 'msup' : 'msub', base: last, script });
      } else if (tokens[at] === "'") { at++; out.push({ type: 'msup', base: out.pop() || { type: 'mrow', kids: [] }, script: { type: 'mo', text: '′' } }); } else { const x = one(); if (x) out.push(x); }
    }
    at++;
    return out;
  };
  const kids = list();
  return isKnown && kids.length ? row(kids) : null;
}

/** The words of a typed formula, or null where it holds more than is read here. */
function typedFormula(tex) {
  if (tex.length > 300) return null;
  const tree = treeOf(tex.replace(/\^\s*(?:\{\s*)?\\circ(?![A-Za-z])\s*\}?/g, '°'));
  if (!tree) return null;
  // ($\approx$2.6), whose sign stands by itself
  if (tree.type === 'mo') return null;
  return ` ${speech(interpret(tree))} `;
}

module.exports = { typedFormula };
