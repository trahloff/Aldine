/**
 * A notation by its look: the letter, its style and accent, and what stands
 * above it; whatever index it has below. So m_i^a and \mathit{m}^{a} are one,
 * and \mathbf{m}^a is another. It is read from the tree of a formula and from
 * what an author types, and written as an author would type it.
 */

const { partsOf } = require('./nodes.js');

const SCRIPTED = /^m(?:sub|sup|subsup)$/;
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const alone = (x) => (x?.type === 'mrow' && x.kids.filter((k) => k.type !== 'mspace').length === 1 ? alone(x.kids.find((k) => k.type !== 'mspace')) : x);

/** The letters of Unicode's alphabets for formulas, by their style; the two bold ones are one, as \bm and \mathbf are typed for either. */
const STYLES = [
  ['bf', /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]$/u], ['cal', /^[\u{1d49c}-\u{1d503}ℬℰℱℋℐℒℳℛℯℊℴ]$/u],
  ['frak', /^[\u{1d504}-\u{1d537}\u{1d56c}-\u{1d59f}ℭℌℑℜℨ]$/u], ['bb', /^[\u{1d538}-\u{1d56b}ℂℍℕℙℚℝℤ]$/u], ['sf', /^[\u{1d5a0}-\u{1d66f}\u{1d756}-\u{1d7cb}]$/u], ['tt', /^[\u{1d670}-\u{1d6a3}]$/u],
];
const COMMANDS = { bf: 'mathbf', cal: 'mathcal', frak: 'mathfrak', bb: 'mathbb', sf: 'mathsf', tt: 'mathtt', rm: 'mathrm' };
const FACES = { mathbf: 'bf', boldsymbol: 'bf', bm: 'bf', mathcal: 'cal', mathscr: 'cal', mathfrak: 'frak', mathbb: 'bb', mathds: 'bb', mathsf: 'sf', mathtt: 'tt', mathrm: 'rm', mathit: 'it', textit: 'it', textrm: 'rm', textbf: 'bf', text: 'rm', operatorname: 'rm' };
const GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', ell: 'ℓ', partial: '∂', nabla: '∇', hbar: 'ℏ', infty: '∞' };
/** What an author's command stands for in a table, and never what every object of the language has, \constructor. */
const known = (table, name) => (Object.hasOwn(table, name) ? table[name] : '');
const NAMES = new Map(Object.entries(GREEK).map(([name, letter]) => [letter, name]));
const ACCENTS = { hat: /^[\^ˆ\u0302]$/, tilde: /^[~˜∼\u0303]$/, bar: /^[¯‾\u0304\u0305―−]$/, vec: /^[→⃗\u20d7⟶]$/, dot: /^[˙\u0307]$/, ddot: /^[¨\u0308]$/, check: /^[ˇ\u030c]$/ };
const LIKE = { widehat: 'hat', widetilde: 'tilde', overline: 'bar' };

function styleOf(x) {
  const own = STYLES.find(([, letters]) => letters.test(x.text))?.[0] || (/^b[fi]$/.test(x.face || '') ? 'bf' : /^(?:cal|frak|bb|sf|tt)$/.test(x.face || '') ? x.face : '');
  return own || (x.upright && /^[A-Za-z]$/.test(x.text) ? 'rm' : 'it');
}
/** The letter without its style. ϵ and ε, ϕ and φ are two letters each for TeX, and one where Unicode takes the styles away. */
function letterOf(x) {
  const code = x.text.codePointAt(0);
  if (code >= 0x1d6a8 && code <= 0x1d7cb) { const own = [...'∂ϵϑϰϕϱϖ'][(code - 0x1d6a8) % 58 - 51]; if (own) return own; }
  return STYLES.some(([, letters]) => letters.test(x.text)) || code >= 0x1d400 ? x.text.normalize('NFKC') : x.text;
}
const isLetter = (x) => x?.type === 'mi' && !x.operator && [...x.text].length === 1;
const accentOf = (x) => ((x?.type === 'mover' || x?.type === 'munder') && x.accent ? Object.keys(ACCENTS).find((name) => x.type === 'mover' && ACCENTS[name].test(x.script?.text || '')) || null : null);

/** The look of a letter with its accent, "bf hat x"; '' for all else. */
function lookOf(x) {
  const it = alone(x);
  if (isLetter(it)) return `${styleOf(it)} ${letterOf(it)}`;
  const accent = accentOf(it);
  const inner = accent && alone(it.base);
  return isLetter(inner) ? `${styleOf(inner)} ${accent} ${letterOf(inner)}` : '';
}
/** What stands above, in one line: k+1, without the number that is only the next of k. */
function raisedOf(high) {
  const text = (x) => (!x || x.type === 'mspace' ? '' : SCRIPTED.test(x.type) ? `${text(x.base)}${lowOf(x) ? `_{${text(lowOf(x))}}` : ''}${highOf(x) ? `^{${text(highOf(x))}}` : ''}`
    : isLetter(x) ? `${styleOf(x) === 'it' ? '' : styleOf(x)}${letterOf(x)}` : typeof x.text === 'string' ? x.text.normalize('NFKC').replace(/−/g, '-').replace(/[∗⋆]/g, '*').replace(/\s/g, '') : partsOf(x).map(text).join('|'));
  const kids = high?.type === 'mrow' ? high.kids : [high];
  return kids.map(text).join('').replace(/^(\p{L})[+-]\d+$/u, '$1');
}
/** x^k by its look; '' where its base is no letter. */
function keyOfScript(x) {
  const look = highOf(x) && lookOf(x.base);
  return look ? `script ${look} ^ ${raisedOf(highOf(x))}` : '';
}
/** A name of several letters is the same in italics and upright: authors type it both ways. */
const keyOfName = (name) => `name ${name}`;

// ---- as an author types it
/** The tree of a notation an author typed, by the few commands that stand in one; null for all else. */
function typedTree(tex) {
  const tokens = tex.replace(/^\s*\$|\$\s*$/g, '').match(/\\[A-Za-z]+|\\.|\S/gsu) || [];
  if (!tokens.length || tokens.length > 120) return null;
  let at = 0;
  let isKnown = true;
  const group = (style, depth) => {
    if (depth > 12) { isKnown = false; return { type: 'mrow', kids: [] }; }
    if (tokens[at] !== '{') return one(style, depth + 1) || { type: 'mrow', kids: [] };
    at++;
    const kids = list(style, depth + 1);
    if (tokens[at++] !== '}') isKnown = false;
    return kids.length === 1 ? kids[0] : { type: 'mrow', kids };
  };
  const one = (style, depth) => {
    const token = tokens[at++];
    const name = token?.[0] === '\\' ? token.slice(1) : '';
    if (!token || /^[{}^_&#%~$]$/.test(token)) { isKnown = false; return null; }
    const letter = name ? known(GREEK, name) : /^\p{L}$/u.test(token) ? token : '';
    if (letter) return { type: 'mi', text: letter, face: style === 'rm' ? '' : style, upright: style === 'rm' };
    if (/^\d$/.test(token)) return { type: 'mn', text: token };
    if (known(FACES, name)) return group(known(FACES, name), depth);
    const accent = known(LIKE, name) || name;
    if (name && Object.hasOwn(ACCENTS, accent)) return { type: 'mover', accent: true, base: group(style, depth), script: { type: 'mo', text: { hat: '^', tilde: '~', bar: '¯', vec: '→', dot: '˙', ddot: '¨', check: 'ˇ' }[accent] } };
    if (/^[-+,*/()[\]|.!<>=:;']$/.test(token)) return { type: 'mo', text: token };
    if (/^[,;:! ]$/.test(name)) return { type: 'mspace' };
    if (name === 'prime' || name === 'ast' || name === 'star') return { type: 'mo', text: name === 'prime' ? '′' : '*' };
    isKnown = false;
    return null;
  };
  const list = (style, depth) => {
    const out = [];
    while (isKnown && at < tokens.length && tokens[at] !== '}') {
      if (/^[\^_]$/.test(tokens[at])) {
        const isUp = tokens[at++] === '^';
        const script = group(style === 'rm' ? 'it' : style, depth);
        const last = out.pop();
        if (!last || (isUp ? highOf(last) : lowOf(last))) { isKnown = false; break; }
        const [base, low, high] = [SCRIPTED.test(last.type) ? last.base : last, isUp ? lowOf(last) : script, isUp ? script : highOf(last)];
        out.push(low && high ? { type: 'msubsup', base, low, high } : { type: isUp ? 'msup' : 'msub', base, script });
      } else if (tokens[at] === "'" && out.length && !highOf(out.at(-1))) {
        let primes = 0;
        while (tokens[at] === "'") { at++; primes++; }
        const base = out.pop();
        const high = { type: 'mo', text: ['', '′', '″', '‴'][primes] || '′'.repeat(primes) };
        out.push(SCRIPTED.test(base.type) ? { type: 'msubsup', base: base.base, low: lowOf(base), high } : { type: 'msup', base, script: high });
      } else { const x = one(style, depth); if (x) out.push(x); }
    }
    return out;
  };
  const kids = list('it', 0);
  return isKnown && at >= tokens.length && kids.length ? (kids.length === 1 ? kids[0] : { type: 'mrow', kids }) : null;
}
/** What an author's notation is the look of: { kind, key }, or null. Signs are for others to know. */
function notationOf(tex) {
  const tree = typedTree(tex);
  if (!tree) return null;
  if (highOf(tree)) { const key = keyOfScript(tree); return key ? { kind: 'script', key } : null; }
  const kids = tree.type === 'mrow' ? tree.kids.filter((k) => k.type !== 'mspace') : [];
  if (kids.length < 2 || !kids.every(isLetter) || new Set(kids.map(styleOf)).size > 1) return null;
  return { kind: 'name', key: keyOfName(kids.map(letterOf).join('')) };
}

const typedLetter = (x) => {
  const [style, letter] = [styleOf(x), letterOf(x)];
  const own = NAMES.has(letter) ? `\\${NAMES.get(letter)}` : /^[A-Za-z]$/.test(letter) ? letter : null;
  return own && (style === 'it' ? own : `\\${style === 'bf' && own[0] === '\\' ? 'boldsymbol' : COMMANDS[style]}{${own}}`);
};
/** A node as an author would type it; null where it holds more than is typed here. */
function typed(x) {
  const it = alone(x);
  if (!it) return null;
  if (isLetter(it)) return typedLetter(it);
  if (it.type === 'mn') return /^[\d.]+$/.test(it.text.normalize('NFKC')) ? it.text.normalize('NFKC') : null;
  if (it.type === 'mspace') return '';
  if (it.type === 'mo') return { '−': '-', '∗': '*', '⋆': '*', '′': '\\prime' }[it.text] || (/^[-+,*/()[\]|.!<>=:;]$/.test(it.text) ? it.text : null);
  const accent = accentOf(it);
  if (accent) { const inner = typed(it.base); return inner && `\\${accent}{${inner}}`; }
  if (SCRIPTED.test(it.type)) {
    const [base, low, high] = [it.base, lowOf(it), highOf(it)].map((y) => (y ? typed(y) : ''));
    return [base, low, high].includes(null) ? null : `${base}${low ? `_{${low}}` : ''}${high ? `^${high.length === 1 ? high : `{${high}}`}` : ''}`;
  }
  if (it.type !== 'mrow') return null;
  const parts = it.kids.map(typed);
  return parts.includes(null) ? null : parts.reduce((all, part) => all + (/\\[A-Za-z]+$/.test(all) && /^[A-Za-z]/.test(part) ? ' ' : '') + part, '');
}
/** x^k as an author would type it, without its index; '' where that would not be read as the same. */
function typedScript(x) {
  const [base, high] = [typed(x.base), typed(highOf(x))];
  const tex = base && high ? `${base}^${high.length === 1 ? high : `{${high}}`}` : '';
  return tex && tex.length <= 80 && notationOf(tex)?.key === keyOfScript(x) ? tex : '';
}

module.exports = { SCRIPTED, alone, highOf, isLetter, keyOfName, keyOfScript, letterOf, lookOf, lowOf, notationOf, styleOf, typed, typedScript };
