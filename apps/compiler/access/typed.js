/**
 * A short formula as it is typed, such as the label of an arrow, as a tree of
 * the kind mathlist.js makes: for where the record does not tell what was set.
 */
const { row } = require('./mathlist.js');

const SIGNS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', ell: 'ℓ', infty: '∞', emptyset: '∅', varnothing: '∅', hbar: 'ℏ',
};
const MARKS = {
  cong: '≅', sim: '∼', simeq: '≃', approx: '≈', equiv: '≡', le: '≤', leq: '≤', leqslant: '⩽', ge: '≥', geq: '≥', geqslant: '⩾', ne: '≠', neq: '≠', in: '∈', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  sqsubset: '⊏', sqsubseteq: '⊑', sqsupseteq: '⊒', prec: '≺', preceq: '⪯', succ: '≻', succeq: '⪰', perp: '⊥', bot: '⊥', top: '⊤', vdash: '⊢', dashv: '⊣', models: '⊨', mid: '∣', parallel: '∥', times: '×', cdot: '·', circ: '∘', bullet: '∙',
  otimes: '⊗', oplus: '⊕', boxtimes: '⊠', odot: '⊙', wedge: '∧', vee: '∨', cap: '∩', cup: '∪', sqcup: '⊔', setminus: '∖', pm: '±', ast: '∗', star: '⋆', dagger: '†', square: '□', Box: '□', partial: '∂', nabla: '∇', forall: '∀', exists: '∃', sharp: '♯', flat: '♭', natural: '♮',
  to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', Longrightarrow: '⟹', longrightarrow: '⟶', mapsto: '↦', hookrightarrow: '↪', rightarrowtail: '↣', twoheadrightarrow: '↠', leadsto: '⇝', rightsquigarrow: '⇝', longmapsto: '⟼', hookleftarrow: '↩', dashrightarrow: '⇢', longleftarrow: '⟵', Longleftrightarrow: '⟺', rightleftharpoons: '⇌', uparrow: '↑', downarrow: '↓',
  sum: '∑', prod: '∏', coprod: '∐', int: '∫', langle: '⟨', rangle: '⟩', llbracket: '⟦', rrbracket: '⟧', lVert: '‖', rVert: '‖', Vert: '‖', lvert: '|', rvert: '|', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋', ldots: '…', dots: '…', cdots: '⋯', prime: '′', colon: ':', lbrace: '{', rbrace: '}',
  wr: '≀', lrcorner: '⌟', ulcorner: '⌜', urcorner: '⌝', llcorner: '⌞',
};
const ACCENTS = { hat: '^', widehat: '^', tilde: '~', widetilde: '~', bar: '¯', overline: '¯', vec: '⃗', dot: '˙', ddot: '¨', check: 'ˇ', breve: '˘', mathring: '˚' };
const FUNCTIONS = /^(id|dim|ker|deg|det|exp|log|lim|max|min|sup|inf|Hom|hom|gcd|arg|sinh?|cosh?|tanh?|coth?|sec|csc|arcsin|arccos|arctan|Pr|ln)$/;
/** Commands that change how signs look or stand, not what they are. */
const LOOKS = /^(scriptstyle|scriptscriptstyle|textstyle|displaystyle|scriptsize|tiny|small|footnotesize|normalsize|rm|it|bf|sf|tt|cal|left|right|[bB]igg?[lrm]?|limits|nolimits|ensuremath|mathrel|mathbin|mathop|mathord|mathopen|mathclose|mathpunct|mathstrut|strut|displaylimits|quad|qquad|boldmath)$/;
const FACES = {
  mathbb: [0x1d538, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }], Bbb: [0x1d538, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }],
  mathcal: [0x1d49c, { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' }], mathfrak: [0x1d504, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }], mathbf: [0x1d400, {}], boldsymbol: [0x1d468, {}], bm: [0x1d468, {}],
};
FACES.mathscr = FACES.mathcal;
/** The same for all that follows in a group: {\bf a}. */
const SWITCHES = { bf: FACES.mathbf, cal: FACES.mathcal };
/** A letter in the face of one of FACES. */
const faced = (letter, [first, others]) => others[letter] || (/[A-Za-z]/.test(letter) ? String.fromCodePoint(first + letter.charCodeAt(0) - (letter < 'a' ? 65 : 71)) : letter);

/** The tree of `tex`, or null when it holds what cannot be told. */
function typedFormula(tex) {
  const found = [...tex.matchAll(/(\s*)(\\[A-Za-z@]+\*?|\\[^]|[^\s])/g)];
  const tokens = found.map((m) => m[2]);
  let at = 0;
  let isKnown = true;
  let depth = 0;
  /** The next group, without its braces, or the next sign. */
  const argument = (face, isUpright) => {
    if (tokens[at] !== '{') return part(face, isUpright);
    at++;
    const kids = list('}', face, isUpright);
    at++;
    return kids.length === 1 ? kids[0] : row(kids);
  };
  /** The words of a group, with their blanks. */
  const words = () => {
    if (tokens[at] !== '{') return tokens[at++] || '';
    let open = 0;
    let out = '';
    do { const t = tokens[at++]; if (t === '{') open++; else if (t === '}') open--; else if (/^\\|^\$$/.test(t)) isKnown = false; else out += (found[at - 1][1] && out && ' ') + t; } while (open && at < tokens.length);
    return out;
  };
  function part(face, isUpright) {
    const t = tokens[at++];
    if (t === undefined || depth > 40) { isKnown = false; return null; }
    if (t === '{') { at--; return argument(face, isUpright); }
    if (/^\d$/.test(t)) { let text = t; while (/^\d$/.test(tokens[at] || '')) text += tokens[at++]; return { type: 'mn', text }; }
    if (/^\p{L}$/u.test(t)) return { type: 'mi', text: face ? faced(t, face) : t, ...(isUpright && { upright: true }) };
    if (t[0] !== '\\') { if (/[#&$%~"]/.test(t)) isKnown = false; return { type: 'mo', text: t === '-' ? '−' : t === '*' ? '∗' : t }; }
    const name = t.slice(1);
    if (SIGNS[name]) return { type: 'mi', text: SIGNS[name], ...(/^[A-Z]/.test(name) && { upright: true }) };
    if (MARKS[name]) return { type: 'mo', text: MARKS[name] };
    if (name === '{' || name === '}' || name === '|') return { type: 'mo', text: name === '|' ? '‖' : name };
    if (ACCENTS[name]) return { type: 'mover', base: argument(face, isUpright), script: { type: 'mo', text: ACCENTS[name] }, accent: true };
    if (FACES[name]) return argument(FACES[name]);
    if (/^(text(rm|it|bf|sf|tt|normal|up)?|mbox|hbox|operatorname\*?|math(rm|sf|tt|it|up|normal))$/.test(name)) {
      const from = at;
      const text = words();
      const isText = /^(text|mbox|hbox)/.test(name);
      if (isKnown && (isText ? /^[A-Za-z]+( [A-Za-z]+)*$/ : /^[A-Za-z]+$/).test(text)) return isText && text.length > 1 ? { type: 'mtext', text } : { type: 'mi', text, upright: true };
      isKnown = true;
      at = from;
      return argument(null, true);
    }
    if (/^(d?t?frac)$/.test(name)) return { type: 'mfrac', top: argument(face), bottom: argument(face), bar: true };
    if (/^(overset|stackrel)$/.test(name)) { const script = argument(face); return { type: 'mover', base: argument(face), script }; }
    if (name === 'underset') { const script = argument(face); return { type: 'munder', base: argument(face), script }; }
    if (FUNCTIONS.test(name)) return { type: 'mi', text: name, upright: true, operator: true };
    if (name === 'begin') return matrix();
    if (LOOKS.test(name)) return { type: 'gap', isUpright: name === 'rm', face: SWITCHES[name] };
    if (/^[,;:!> ]$/.test(name)) return { type: 'gap' };
    isKnown = false;
    return null;
  }
  /** The rows of a matrix whose \begin has just been read. */
  function matrix() {
    const name = words();
    const [, sides] = /^([bBpvV]|small)?matrix$/.exec(name) || [];
    if (!/^(?:[bBpvV]|small)?matrix$/.test(name)) { isKnown = false; return null; }
    const rows = [[]];
    while (isKnown && at < tokens.length) {
      const kids = list(['&', '\\\\', '\\end']);
      rows.at(-1).push(kids.length === 1 ? kids[0] : row(kids));
      const t = tokens[at++];
      if (t === '\\\\') rows.push([]);
      if (t === '\\end') break;
    }
    if (words() !== name) isKnown = false;
    // \\ behind the last row
    if (rows.length > 1 && rows.at(-1).every((x) => x.type === 'mrow' && !x.kids.length)) rows.pop();
    const table = { type: 'mtable', rows };
    const [open, close] = { b: '[]', B: '{}', p: '()', v: '||', V: '‖‖' }[sides] || [];
    return open ? row([{ type: 'mo', text: open, fence: true }, table, { type: 'mo', text: close, fence: true }]) : table;
  }
  function list(shut, face, isUpright) {
    const out = [];
    depth++;
    let upright = isUpright;
    const isEnd = (t) => (Array.isArray(shut) ? shut.includes(t) : t === shut);
    while (at < tokens.length && !isEnd(tokens[at]) && isKnown) {
      const t = tokens[at];
      if (t === "'" || t === '^' || t === '_') {
        const base = out.pop() || row([]);
        let low = null;
        const high = [];
        for (;;) {
          if (tokens[at] === "'") { at++; high.push({ type: 'mo', text: '′' }); } else if (tokens[at] === '^') { at++; high.push(argument()); } else if (tokens[at] === '_' && !low) { at++; low = argument(); } else break;
        }
        const up = high.length > 1 ? row(high) : high[0];
        out.push(low && up ? { type: 'msubsup', base, low, high: up } : low ? { type: 'msub', base, script: low } : { type: 'msup', base, script: up });
        continue;
      }
      const x = part(face, upright);
      if (x?.isUpright) upright = true;
      if (x?.face && x.type === 'gap') face = x.face;
      if (x && x.type !== 'gap') out.push(x);
    }
    depth--;
    // \left( and \right) around a matrix
    for (const [i, x] of out.entries()) if (x.type === 'mtable' && out[i - 1]?.type === 'mo' && out[i + 1]?.type === 'mo') { out[i - 1].fence = true; out[i + 1].fence = true; }
    // letters of one upright word
    return out.reduce((kids, x) => {
      const last = kids.at(-1);
      if (x.type === 'mi' && x.upright && last?.type === 'mi' && last.upright && /^[A-Za-z]+$/.test(last.text + x.text)) last.text += x.text;
      else kids.push(x);
      return kids;
    }, []);
  }
  const kids = list(null);
  return isKnown && kids.length ? row(kids) : null;
}

module.exports = { typedFormula, SIGNS, MARKS, FUNCTIONS };
