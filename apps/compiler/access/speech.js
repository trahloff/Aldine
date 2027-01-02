/** A formula's tree (mathlist.js) in English words, for readers that do not read MathML. */
const { BOLD_ELL, GREEK_ORDER, OLDER, plainLetter } = require('./mathchars.js');
const { UNIT_NAMES, unitOverPoint, holdsSubstance } = require('./meaning.js');
const { WIDEST, barsBefore, kept } = require('./brackets.js');
const { isLeaf, partsOf } = require('./nodes.js');
const { forget, remembered } = require('./remember.js');
const { nameOfSign } = require('./signnames.js');

const SIGNS = {
  '⏦': 'alternating current',
  '↛': 'right arrow with stroke', '↮': 'left right arrow with stroke', '⊮': 'does not force', '⊯': 'negated double vertical bar double right turnstile',
  '=': 'equals', '+': 'plus', '−': 'minus', '-': 'minus', '±': 'plus or minus', '∓': 'minus or plus', '×': 'times', '·': 'dot', '⋅': 'dot', '∗': 'star', '*': 'star', '÷': 'divided by', '/': 'over',
  '<': 'is less than', '>': 'is greater than', '≤': 'is less than or equal to', '≥': 'is greater than or equal to', '⩽': 'is less than or equal to', '⩾': 'is greater than or equal to',
  '≠': 'is not equal to', '≈': 'is approximately', '≡': 'is identical to', '∼': 'is distributed as, or similar to,', '≃': 'is asymptotically equal to', '≅': 'is isomorphic to', '∝': 'is proportional to',
  '≪': 'is much less than', '≫': 'is much greater than', '≻': 'curly greater than', '≺': 'curly less than', '⪰': 'curly greater than or equal to', '⪯': 'curly less than or equal to',
  '∈': 'in', '∉': 'not in', '∋': 'contains', '⊂': 'is a subset of', '⊆': 'is a subset of or equal to', '⊃': 'is a superset of', '⊇': 'is a superset of or equal to', '⊏': 'square subset', '⊐': 'square superset',
  '∪': 'union', '∩': 'intersection', '∖': 'set minus', '∅': 'the empty set', '∧': 'and', '∨': 'or', '¬': 'not', '∀': 'for all', '∃': 'there exists', '⊢': 'proves', '⊨': 'models', '⊧': 'models',
  '→': 'to', '←': 'left arrow', '↦': 'maps to', '⇒': 'implies', '⇐': 'is implied by', '⇔': 'if and only if', '↔': 'left right arrow', '↪': 'embeds into',
  '⟶': 'to', '⟵': 'left arrow', '⟹': 'implies', '⟸': 'is implied by', '⟷': 'left right arrow', '⟺': 'if and only if', '⟼': 'maps to',
  '∞': 'infinity', '∂': 'partial', '∇': 'nabla', '∑': 'sum', '∏': 'product', '∐': 'coproduct', '∫': 'integral', '∮': 'contour integral', '⋃': 'union', '⋂': 'intersection', '⨁': 'direct sum', '⨂': 'tensor product',
  '⊕': 'direct sum', '⊗': 'tensor', '⊙': 'circled dot', '∘': 'composed with', '†': 'dagger', '#': 'hash', '‡': 'double dagger', '′': 'prime', '″': 'double prime', '‴': 'triple prime', '⊥': 'perpendicular', '⊤': 'top', '√': 'root',
  '|': 'vertical bar', '‖': 'double vertical bar', '∥': 'parallel to', '⟂': 'perpendicular to', '⫫': 'is independent of', '⫝': 'is independent of', '∣': 'vertical bar', '∤': 'does not divide', '⊈': 'is not a subset of or equal to', '⊉': 'is not a superset of or equal to',
  '…': 'dot dot dot', '⋯': 'dot dot dot', '⋮': 'vertical dots', '⋱': 'diagonal dots', '⋰': 'rising diagonal dots', '(': 'open paren', ')': 'close paren', '[': 'open bracket', ']': 'close bracket', '{': 'open brace', '}': 'close brace',
  '⟨': 'open angle bracket', '⟩': 'close angle bracket', '⌊': 'open floor', '⌋': 'close floor', '⌈': 'open ceiling', '⌉': 'close ceiling', ',': 'comma', ';': 'semicolon', ':': 'colon', '.': 'period',
  '§': 'section sign', '!': 'factorial', 'ℓ': 'ell', 'ℏ': 'h bar', '%': 'percent', '\\': 'backslash', '∠': 'angle', '△': 'triangle', '□': 'square', '⋆': 'star', '°': 'degrees', '∙': 'bullet', '•': 'bullet', '\ufffd': 'unknown symbol',
  '≳': 'is greater than or about', '⋈': 'join', '≐': 'equals, with a dot above,', '≌': 'is congruent to', '≲': 'is less than or about', '⇝': 'leads to', '↠': 'maps onto', '↑': 'up arrow', '↓': 'down arrow', '↗': 'up right arrow', '↘': 'down right arrow', '⋀': 'and', '⋁': 'or', '⨿': 'coproduct', '★': 'star',
  '⊲': 'left triangle', '⊳': 'right triangle', '⊴': 'left triangle or equal', '⊵': 'right triangle or equal', '▹': 'right triangle', '◃': 'left triangle', '⊑': 'square subset or equal', '⊒': 'square superset or equal', '✓': 'check mark', '✗': 'cross',
  '▷': 'right triangle', '◁': 'left triangle', '▶': 'black right triangle', '◀': 'black left triangle', '▽': 'down triangle', '▿': 'down triangle', '▾': 'black down triangle', '▵': 'triangle', '▴': 'black triangle',
  '∴': 'therefore', '∵': 'because', '⩴': 'is defined as', '␣': 'visible space', '≔': 'is defined as', '≕': 'defines', '≜': 'is defined as', '≍': 'is of the same order as', '≼': 'curly less than or equal to', '≽': 'curly greater than or equal to',
  '≾': 'precedes or is similar to', '≿': 'succeeds or is similar to', '≦': 'is less than or equal to', '≧': 'is greater than or equal to', '⋘': 'is very much less than', '⋙': 'is very much greater than',
  '∄': 'there is no',   '⊊': 'is a proper subset of', '⊋': 'is a proper superset of', '⊖': 'circled minus', '⊘': 'circled slash', '⊛': 'circled star', '⊚': 'circled ring', '⊓': 'square intersection', '⊔': 'square union',
  '⊎': 'disjoint union', '⨆': 'square union', '⨅': 'square intersection', '⨄': 'disjoint union', '⨀': 'circled dot', '⊞': 'boxed plus', '⊟': 'boxed minus', '⊠': 'boxed times', '⊡': 'boxed dot',
  '⋉': 'left semidirect product', '⋊': 'right semidirect product', '⊣': 'left tack', '⊩': 'forces', '⫣': 'barred left tack', '⇀': 'right harpoon', '↼': 'left harpoon', '⇁': 'right harpoon down',
  '↽': 'left harpoon down', '⇌': 'right and left harpoons', '⇋': 'left and right harpoons', '⇉': 'two right arrows', '⇇': 'two left arrows', '⇆': 'left and right arrows', '⇄': 'right and left arrows',
  '⇑': 'double up arrow', '⇓': 'double down arrow', '↕': 'up down arrow', '⇕': 'double up down arrow', '↖': 'up left arrow', '↙': 'down left arrow', '♯': 'sharp', '♭': 'flat', '♮': 'natural',
  '∬': 'double integral', '∭': 'triple integral', '⨌': 'quadruple integral', '∯': 'surface integral', '∰': 'volume integral', '⟦': 'open double bracket', '⟧': 'close double bracket', '⦇': 'open double paren', '⦈': 'close double paren',
  '∦': 'is not parallel to',
  '∁': 'complement', '⩕': 'double wedge', '⩔': 'double vee', '⩀': 'intersection with dot', '⨙': 'integral with intersection', '⨚': 'integral with union', '⌣': 'smile', '⌢': 'frown', '∳': 'anticlockwise contour integral', '∲': 'clockwise contour integral', '⨏': 'mean integral', '⨐': 'circulation integral', '⨖': 'integral with square', '⟮': 'open paren', '⟯': 'close paren',
  '↤': 'maps from', '⟻': 'maps from', '⤇': 'maps to', '⤆': 'maps from', '⟾': 'maps to', '⟽': 'maps from', '↩': 'left arrow with hook', '↫': 'left arrow with loop', '↬': 'right arrow with loop', '↭': 'left right wave arrow', '⇜': 'wavy left arrow', '↶': 'arrow turning left', '↷': 'arrow turning right',
  '↰': 'up arrow with tip left', '↱': 'up arrow with tip right', '⇅': 'up and down arrows', '⇵': 'down and up arrows', '⇈': 'two up arrows', '⇊': 'two down arrows', '⇗': 'double up right arrow', '⇘': 'double down right arrow', '⇖': 'double up left arrow', '⇙': 'double down left arrow', '⟜': 'left multimap',
  '↿': 'up harpoon', '↾': 'restricted to', '⇃': 'down harpoon left', '⇂': 'down harpoon', '⥍': 'up and down harpoon', '⥌': 'up and down harpoon', '⨉': 'times', '⨇': 'big double wedge', '⨈': 'big double vee', '⨃': 'disjoint union', '∱': 'clockwise integral', '⨑': 'anticlockwise integral', '⨍': 'mean integral', '⨎': 'integral with double stroke', '⨋': 'sum integral', '∫⋯∫': 'multiple integral',
  '∕': 'over', '⧸': 'slash', '⟋': 'slash', '⟍': 'backslash', '⋄': 'diamond', '◆': 'black diamond', '♢': 'diamond', '∸': 'monus', '∔': 'dot plus', '⨰': 'times with a dot', '⋇': 'division times', '⋏': 'curly wedge', '⋎': 'curly vee', '⊼': 'nand', '⊻': 'exclusive or', '⨝': 'join', '≀': 'wreath product', '⋋': 'left semidirect product', '⋌': 'right semidirect product',
  '⋒': 'double intersection', '⋓': 'double union', '⊝': 'circled dash', '◯': 'circle', '⌀': 'diameter', '∡': 'measured angle', '∢': 'spherical angle', '℘': 'Weierstrass p', '⅁': 'turned G', '⋔': 'is transverse to', '≬': 'between', '◫': 'box divided in two', '⧆': 'boxed star', '⧅': 'boxed backslash', '⧄': 'boxed slash',
  '≗': 'equals, with a ring above,', '≖': 'equals, with a ring in it,', '≑': 'is geometrically equal to', '≒': 'is approximately equal to or the image of', '≓': 'is the image of or approximately equal to', '⊫': 'double vertical bar double right turnstile', '⊪': 'triple vertical bar right turnstile', '⫤': 'left double tack', '⫥': 'double vertical bar double left turnstile',
  '≶': 'is less than or greater than', '≷': 'is greater than or less than', '⋚': 'is less than equal to or greater than', '⋛': 'is greater than equal to or less than', '⪋': 'less than above double line equal above greater than', '⪌': 'greater than above double line equal above less than', '⋖': 'is less than with dot', '⋗': 'is greater than with dot',
  '⪅': 'is less than or about', '⪆': 'is greater than or about', '⪇': 'is less than, not equal to', '⪈': 'is greater than, not equal to', '≨': 'is less than but not equal to', '≩': 'is greater than but not equal to', '⋦': 'is less than but not equivalent to', '⋧': 'is greater than but not equivalent to', '⪉': 'is less than and not approximate', '⪊': 'is greater than and not approximate', '⪕': 'slanted equal to or less than', '⪖': 'slanted equal to or greater than',
  '⫋': 'is a proper subset of', '⫌': 'is a proper superset of', '⫅': 'is a subset of or equal to', '⫆': 'is a superset of or equal to', '⋐': 'double subset', '⋑': 'double superset', '⋤': 'square subset, not equal', '⋥': 'square superset, not equal',
  '⋞': 'equals or precedes', '⋟': 'equals or succeeds', '⪱': 'precedes, not equal to,', '⪲': 'succeeds, not equal to,', '⪳': 'precedes or equals', '⪴': 'succeeds or equals', '⋨': 'precedes but is not equivalent to', '⋩': 'succeeds but is not equivalent to', '⪷': 'precedes or is about', '⪸': 'succeeds or is about', '⪹': 'precedes above not almost equal to', '⪺': 'succeeds above not almost equal to',
  '⦀': 'triple vertical bar', '⌜': 'upper left corner', '⌝': 'upper right corner', '⌞': 'lower left corner', '⌟': 'lower right corner', '⟅': 'open bag', '⟆': 'close bag', '⦉': 'open angle bracket with bar', '⦊': 'close angle bracket with bar', '☆': 'star', '✶': 'star', '✱': 'star', '■': 'black square', '●': 'black circle', '▲': 'black triangle', '▼': 'black down triangle', '⬬': 'black ellipse', '⬭': 'ellipse', '✔': 'check mark', '✘': 'cross', '✕': 'cross', '✠': 'Maltese cross', '☡': 'dangerous bend',
  '♣': 'clubs', '♡': 'hearts', '♠': 'spades', '☾': 'moon', '☽': 'moon', '¶': 'paragraph sign', '€': 'euro', '£': 'pound sign',
  '⊸': 'linear implication', '⅋': 'par', '◇': 'diamond', '♦': 'black diamond', '◊': 'lozenge', '⧫': 'black lozenge', '▯': 'rectangle', '⊬': 'does not prove', '⊭': 'does not model', '⩞': 'double barred wedge', '⊺': 'intercal', '⬝': 'dot', '⨾': 'fat semicolon', '⑊': 'double backslash',
  '⫽': 'double slash', '⫴': 'interleaved with', '⫼': 'interleaving', '⫾': 'white bar', '↣': 'right arrow with tail', '⇾': 'open right arrow', '⇽': 'open left arrow', '⇿': 'open left right arrow', '⇢': 'dashed right arrow', '⇠': 'dashed left arrow', '⤏': 'dashed right arrow', '⤎': 'dashed left arrow', '↻': 'clockwise circle arrow', '↺': 'anticlockwise circle arrow',
  '⟲': 'anticlockwise circle arrow', '⟳': 'clockwise circle arrow', '⇛': 'triple right arrow', '⇚': 'triple left arrow', '↯': 'lightning bolt', '○': 'circle', 'Ⓢ': 'circled capital S', '⌽': 'circled bar', '⦶': 'circled bar', '⦵': 'circle with horizontal bar', '⦸': 'circled backslash', '⧀': 'circled less than', '⧁': 'circled greater than', '⧈': 'boxed square',
  '⧇': 'boxed circle', '⧹': 'backslash', '℧': 'mho', '¥': 'yen', 'Ⅎ': 'turned F', 'ð': 'eth', 'ϝ': 'digamma', '𝟋': 'digamma', '϶': 'such that', '≏': 'equals, with a bump,', '≎': 'equals, with two bumps,', '≊': 'is approximately or equal to', 'ℵ': 'aleph', 'ℶ': 'beth',
  '⎰': 'open moustache', '⎱': 'close moustache', '⟪': 'open double angle bracket', '⟫': 'close double angle bracket', '⦅': 'open double paren', '⦆': 'close double paren', '⦃': 'open double brace', '⦄': 'close double brace',
  '❲': 'open tortoise shell bracket', '❳': 'close tortoise shell bracket', '⪵': 'precedes, not equal to,', '⪶': 'succeeds, not equal to,', '≆': 'is congruent, not equal to,', '∽': 'reversed similar to', '≂': 'minus over tilde',
  '⋍': 'reversed similar or equal to', '≋': 'triple tilde', '≙': 'corresponds to', '≚': 'equals, with a v above,', '≘': 'equals, with an arc above,', '≛': 'equals, with a star above,', '⩦': 'equals, with a dot below,',
  '⊜': 'circled equals', '∷': 'proportion', '∹': 'dash colon', '⋕': 'equal and parallel to', '↞': 'two-headed left arrow', '↟': 'two-headed up arrow', '↡': 'two-headed down arrow', '↢': 'left arrow with tail', '↥': 'up arrow from a bar',
  '↧': 'down arrow from a bar', '⇡': 'dashed up arrow', '⇣': 'dashed down arrow', '⤢': 'arrow up right and down left', '⤡': 'arrow up left and down right', '⤊': 'triple up arrow', '⤋': 'triple down arrow', '⟿': 'long wavy right arrow',
  '⤤': 'up right arrow with hook', '⤣': 'up left arrow with hook', '⤥': 'down right arrow with hook', '⤦': 'down left arrow with hook', '↲': 'down arrow turning left', '↳': 'down arrow turning right', '⥊': 'left up right down harpoon',
  '⥋': 'left down right up harpoon', '⥮': 'up and down harpoons', '⥯': 'down and up harpoons', '⥢': 'two left harpoons', '⥤': 'two right harpoons', '⥣': 'two up harpoons', '⥥': 'two down harpoons', '⊦': 'asserts',
  '⫪': 'double down tack', '⧟': 'double multimap', '⥽': 'strictly implies', '⥼': 'is strictly implied by', '⊶': 'original of', '⊷': 'image of', '⧢': 'shuffle product', '⊹': 'Hermitian conjugate', '⌐': 'reversed not',
  '⨼': 'interior product', '⨽': 'right interior product', '‵': 'reversed prime', '⟑': 'wedge with a dot', '⟇': 'vee with a dot', '⩓': 'double wedge', '⩖': 'double vee',
  '⊍': 'disjoint union', '⩎': 'double square intersection', '⩏': 'double square union', '⨊': 'sum modulo two', '⨸': 'circled division', '⟐': 'diamond with a dot', '⨪': 'minus with a dot below',
  '⁐': 'close up', '⨘': 'integral with a times sign', '⨛': 'upper integral', '⨜': 'lower integral', '⩿': 'is less than or equal to, with a dot,',
  '⪀': 'is greater than or equal to, with a dot,', '∊': 'in', '∍': 'contains', '♥': 'black hearts', '♧': 'white clubs', '♤': 'white spades', '✡': 'star of David', '∟': 'right angle', '▸': 'black right triangle', '◂': 'black left triangle',
  '▪': 'black square', '▫': 'square', '⬤': 'black circle', '⚬': 'circle', '☉': 'sun', '☿': 'Mercury', '♀': 'Venus', '♁': 'Earth', '♂': 'Mars', '♃': 'Jupiter', '♄': 'Saturn', '♅': 'Uranus', '♆': 'Neptune', '♇': 'Pluto', 'ƛ': 'lambda bar',
  'ℷ': 'gimel', 'ℸ': 'daleth', 'ב': 'beth', 'ג': 'gimel', 'ד': 'daleth',
  '⧵': 'set minus', '⨯': 'cross', 'ħ': 'h bar', '?': 'question mark', 'ı': 'dotless i', 'ȷ': 'dotless j', '⅄': 'turned Y', '¢': 'cent sign', 'Ⓡ': 'circled capital R',
};
const GREEK = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ϵ: 'epsilon', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ϑ: 'theta', ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', µ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ϖ: 'pi',
  ρ: 'rho', ϱ: 'rho', σ: 'sigma', ς: 'final sigma', τ: 'tau', υ: 'upsilon', ϕ: 'phi', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega',
};
/** The name of an operator less the accents Spanish gives it: lím, máx; with `only` no other word. */
const withoutAccents = (word, only) => (!only || only.test(word) ? word.normalize('NFD').replace(/\p{M}/gu, '') : word);
const OPERATORS = { injlim: 'direct limit', projlim: 'inverse limit', sin: 'sine', sen: 'sine', tg: 'tangent', ctg: 'cotangent', cotg: 'cotangent', cos: 'cosine', tan: 'tangent', lim: 'limit', ln: 'natural log', det: 'determinant' };
const ACCENTS = {
  '^': 'hat', '\u030c': 'check', '\u0306': 'breve', '\u20d7': 'vector', 'ˆ': 'hat', '\u0302': 'hat', '~': 'tilde', '˜': 'tilde', '\u0303': 'tilde', '¯': 'bar', '\u0304': 'bar', '\u0301': 'acute', '\u0300': 'grave', '\u0308': 'double dot', _: 'underlined', '˙': 'dot', '\u0307': 'dot', '¨': 'double dot',
  '⃗': 'vector', '→': 'vector', '⟶': 'vector', '←': 'left arrow', '↔': 'left right arrow', '⟷': 'left right arrow', '˘': 'breve', ˇ: 'check', '˚': 'ring', '´': 'acute', '`': 'grave', '⃛': 'triple dot', '⃜': 'four dots', '⌢': 'arc', '⇀': 'right harpoon', '↼': 'left harpoon', '△': 'triangle',
  '\u20d5': 'curved arrow', '\u20e7': 'annuity symbol', '\u20f0': 'asterisk', '\u0310': 'candrabindu', '\u031a': 'corner', '\u0315': 'comma', '\u0312': 'turned comma', '\u0309': 'hook', '\u20e9': 'bridge', '\u20d0': 'left harpoon', '\u20d1': 'right harpoon', '\u0335': 'stroke', '\u0338': 'slash', triangle: 'triangle',
};

/** A word whose letters are all of one alphabet of Unicode's math letters: bold Signature. '' for others. */
function wordInFace(text) {
  const [first] = text;
  const plain = text.normalize('NFKC');
  return [...text].length > 1 && faceWord(first) && /^[A-Za-z]+$/.test(plain) && new Set([...text].map(faceWord)).size === 1 ? `${faceWord(first)}${plain}` : '';
}

/** Δ with a doubled stroke, which has no character of its own, is another letter than Δ. The fonts of 𝕜 have a plain ϝ and ϰ. */
const isDoubleStruck = (x) => x.type === 'mi' && x.face === 'bb' && /^(?![ϝϰ])\p{Script=Greek}$/u.test(x.text);

/** ℋℴm: a word begun with letters of the script alphabet, the sheaf of Homs. '' for others. */
const sheafName = (text) => { const plain = text.normalize('NFKC'); return plain !== text && /^[A-Z][a-z]{2,}$/.test(plain) && faceWord([...text][0]) === 'script ' && !wordInFace(text) ? `script ${plain}` : ''; };

/** What µm and its like are called. */
const UNITS = { m: 'meters', s: 'seconds', g: 'grams', K: 'kelvins', W: 'watts', A: 'amperes', V: 'volts', L: 'liters', l: 'liters', J: 'joules', N: 'newtons', T: 'teslas', F: 'farads', H: 'henries', Hz: 'hertz', C: 'coulombs', Pa: 'pascals', rad: 'radians', as: 'arcseconds', mol: 'moles', M: 'molar', G: 'gauss', Jy: 'janskys', b: 'barns', eV: 'electronvolts', sec: 'seconds' };
const micro = (text) => (/^[μµ]\p{L}/u.test(text) && UNITS[text.slice(1)] ? `micro${UNITS[text.slice(1)]}` : '');

/** What the letters behind a µ of their own make with it: '' where they are no unit. */
const microOf = (letters) => micro(`µ${letters}`);

/** Unicode's math letters: [first, behind the last, how they are called]. */
const FACES = [
  [0x1d400, 0x1d434, 'bold'], [0x1d468, 0x1d49c, 'bold'], [0x1d7ce, 0x1d7d8, 'bold'],
  [0x1d5d4, 0x1d608, 'bold'], [0x1d63c, 0x1d670, 'bold'], [0x1d6a8, 0x1d6e2, 'bold'], [0x1d71c, 0x1d7ca, 'bold'], [0x1d7ec, 0x1d7f6, 'bold'],
  [0x1d49c, 0x1d504, 'script'],
  [0x1d504, 0x1d538, 'fraktur'], [0x1d538, 0x1d56c, 'blackboard'], [0x1d7d8, 0x1d7e2, 'blackboard'],
];
const OLDER_FACES = [[OLDER.bb, 'blackboard'], [OLDER.cal, 'script'], [OLDER.frak, 'fraktur']];
function faceWord(c) {
  if (c === BOLD_ELL) return 'bold ';
  for (const [letters, word] of OLDER_FACES) if (Object.values(letters).includes(c)) return `${word} `;
  const p = c.codePointAt(0);
  const face = FACES.find(([from, to]) => p >= from && p < to);
  return face ? `${face[2]} ` : '';
}

/** The Greek letters with two forms, first the one TeX calls a variant. */
const FORMS = ['εϵ', 'φϕ', 'ϑθ', 'ϱρ', 'ϖπ', 'ϰκ'].map((two) => [...two]);
/** A Greek letter and what it is in each of Unicode's five Greek math alphabets. */
const inEachFace = (c) => [c, ...[0, 1, 2, 3, 4].map((face) => String.fromCodePoint(0x1d6a8 + 58 * face + GREEK_ORDER.indexOf(c)))];
let variants = new Set();
/** What sign() has said in this document: it asks the same few hundred characters again and again. */
const signsSaid = new Map();
const forgetSaid = () => { signsSaid.clear(); forget(); };
/** Has the form TeX calls a variant told as one where a document has both: φ = ϕ is no empty statement; a bold one as well. ϖ looks like no π, and is one everywhere. `has`: how often it has a character. */
const tellApart = (has) => { forgetSaid(); variants = new Set(FORMS.filter((two) => two.every((c) => inEachFace(c).some(has) || two[0] === 'ϖ')).flatMap(([variant]) => inEachFace(variant))); };
/** `letters`: those a document's formulas have in a sans serif or typewriter face and in the usual one. */
const tellSans = (letters) => { forgetSaid(); for (const c of letters) variants.add(c); };
const plainFace = (c) => (/^[\u{1d5a0}-\u{1d5d3}]$/u.test(c) ? 'sans-serif' : /^[\u{1d670}-\u{1d6a3}]$/u.test(c) ? 'typewriter' : '');
let hasDots = false;
/** `both`: a document has x-dot and x·y. Then "x dot y" is said of the product alone, and a dot above is called one where something follows. */
const lookForDots = (both) => { forgetSaid(); hasDots = both; };
const isVariant = (c) => variants.has(c);
let plain = null;
/** `letters`: those a document's formulas have in a face other than bold. A letter that is bold wherever it stands is called by its name alone. */
const tellBold = (letters) => { forgetSaid(); plain = letters; };
const isAlwaysBold = (c) => !!plain && /^[\p{L}∇∂]$/u.test(plainLetter(c)) && faceWord(c) === 'bold ' && !plain.has(plainLetter(c));
const faceSaid = (c) => (isAlwaysBold(c) ? '' : faceWord(c));

const isEmptyPart = (x) => !x || x.type === 'mspace' || (x.type === 'mtext' && !x.text.trim()) || (x.type === 'mrow' && x.kids.every(isEmptyPart));
const proves = (x) => !!x && ((x.type === 'mo' && /^[⊢⊨⊩]$/.test(x.text)) || [...(x.kids || []), x.base].some(proves));
/** What follows may say that two things are alike, s ∼ t; 10 ∼ 20 is a range and ∼ 5 a guess. */
const ALIKE = /^[∼≈≃≅≍≐≗≜]$/;
/** Whether a line has a statement above or below it, Γ ⊢ A, a = b or A → B, or nothing above it: a rule, by which one follows from the other. No number holds a relation, but in brackets. */
function isRule(x) {
  const states = (part, signs = /^[⊢⊨⊩⇒⟹→⟶⊸=≡∈≤≥⇓⊑]$/) => {
    while (part?.type === 'mrow' && !part.named && part.kids.length === 1) [part] = part.kids;
    // one premise above the other
    if (part?.type === 'mtable') return part.rows.flat().some((y) => states(y, signs));
    let depth = 0;
    return (part?.type === 'mrow' ? part.kids : [part]).some((k, i, kids) => {
      if (k?.type === 'mrow' && !k.named && k !== part) return !depth && states(k, signs);
      const sign = k?.type === 'mo' ? k.text : /^m(?:sub|sup|subsup|over|under)$/.test(k?.type) && k.base?.type === 'mo' ? k.base.text : '';
      if (/^[([{⟨⌊⌈⟦]$/.test(sign)) depth++; else if (/^[)\]}⟩⌋⌉⟧]$/.test(sign)) depth--;
      return !depth && signs.test(sign) && k !== part && !(ALIKE.test(sign) && (!i || [kids[i - 1], kids[i + 1]].some((y) => !y || y.type === 'mn')));
    });
  };
  // two premises beside each other are no number
  const isParted = (part) => part?.type === 'mrow' && !part.named && part.kids.some((k, i) => k.type === 'mspace' && i && wordsOrNone(part.kids[i - 1]) && part.kids.slice(i + 1).some((y) => wordsOrNone(y)));
  // π = Γ ⊢ A over Γ ⊢ B names a derivation; of other relations a fraction in the midst of a formula is none
  // but u ∼ v below s ∼ t or below a dash is no number anywhere, nor is Γ, A → Δ; ker(δ: A → B) over im(δ: C → A) is a quotient
  const listsPremises = (part) => { let depth = 0; return part?.type === 'mrow' && part.kids.some((k) => { const sign = k.type === 'mo' ? k.text : ''; if (/^[([{⟨]$/.test(sign)) depth++; else if (/^[)\]}⟩]$/.test(sign)) depth--; return !depth && sign === ','; }); };
  const isStated = (part) => states(part) || states(part, ALIKE);
  const isLoneDash = (part) => (part?.type === 'mrow' && part.kids.length === 1 ? isLoneDash(part.kids[0]) : part?.type === 'mo' && /^[−-]$/.test(part.text));
  if (x.isPart && !x.isInference && ![x.top, x.bottom].every(proves) && !((isStated(x.top) || isLoneDash(x.top)) && (states(x.bottom, ALIKE) || (isStated(x.bottom) && [x.top, x.bottom].some(listsPremises))))) return false;
  return !!x.bar && (!!x.isInference || isParted(x.top) || (isEmptyPart(x.top) && !isEmptyPart(x.bottom)) || states(x.top) || states(x.bottom) || states(x.bottom, ALIKE));
}

/** "is not better than", "does not dominate", "not tilde". */
function negated(word) {
  if (/^(?:strictly )?(precede|succeed|prove|model|divide|force|dominate|majorize|support|satisfie|scale)s\b/.test(word)) return `does not ${word.replace(/s\b/, '').replace(/^satisfie/, 'satisfy').replace('or equals', 'or equal')}`;
  if (/\barrow$/.test(word)) return `${word} with stroke`;
  return word.startsWith('is ') ? word.replace('is ', 'is not ') : `not ${word}`;
}
function sign(c) {
  let said = signsSaid.get(c);
  if (said === undefined) signsSaid.set(c, said = signAnew(c));
  return said;
}
function signAnew(c) {
  if (SIGNS[c]) return SIGNS[c];
  // ‶ and ⩵, which are two of one sign to Unicode
  if (c.normalize('NFKC').length > 1 && nameOfSign(c)) return nameOfSign(c);
  if (isVariant(c) && plainFace(c)) return `${plainFace(c)} ${sign(c.normalize('NFKC'))}`;
  if (isVariant(c)) return `${faceSaid(c)}variant ${GREEK[c] || GREEK[c.normalize('NFKC')]}`;
  const parts = c.normalize('NFD');
  if (parts.length > 1 && parts.endsWith('\u0338')) {
    const struck = parts.slice(0, -1);
    if (/^[\p{L}∂∇]$/u.test(struck.normalize('NFC'))) return `${sign(struck.normalize('NFC'))} slash`;
    const word = SIGNS[struck] || nameOfSign(struck) || struck;
    return negated(word);
  }
  if (parts.length === 2 && ACCENTS[parts[1]] && /^\p{L}/u.test(parts)) return `${sign(parts[0])} ${ACCENTS[parts[1]]}`;
  const letter = plainLetter(c);
  if (GREEK[letter]) return `${letter === c ? '' : faceSaid(c)}${GREEK[letter]}`;
  const small = letter.toLowerCase();
  if (small !== letter && GREEK[small]) return `${letter === c ? '' : faceSaid(c)}capital ${GREEK[small]}`;
  const face = letter !== c && /^[A-Za-z0-9∇∂ℓ]$/.test(letter) ? faceSaid(c) : '';
  return face + (/^[A-Z]$/.test(letter) ? `capital ${letter}` : SIGNS[letter] || nameOfSign(letter) || letter);
}

/** What the second half of a sign is called that is made of two, □→ and :∼: it maps and compares nothing by itself. */
const FIRST = { '⇐': 'left double arrow' };
const BEHIND = { '→': 'right arrow', '⇒': 'right double arrow', '⇐': 'left double arrow', '∼': 'tilde', '≈': 'approximately' };
/** Characters one by one, each with its stroke or accent; the name of a sign without a character as it is. */
const signs = (text) => (/^(?:[A-Za-z]{2,}|a)(?:[ ,-]+[A-Za-z]+)*,?$/.test(text) && text.length > 3 ? text : (text === '∫⋯∫' ? [text] : text.match(/.\p{M}*/gsu) || []).map((c, i) => (i ? BEHIND[c] : text.length > 1 && FIRST[c]) || sign(c)).join(' '));

const isSimple = (x) => !x || ['mi', 'mn', 'mo'].includes(x.type) || (x.type === 'mrow' && x.kids.length < 2 && x.kids.every(isSimple));
const bars = kept(barsBefore);
/** What stands above a line, whose last root says where it ends: "the square root of A over N" is √(A/N) as well. */
const withRootEnded = (x) => (/^m(sqrt|root)$/.test(x?.type) ? { ...x, hasEnd: true } : x?.type === 'mrow' && !x.fenced && !x.named && /^m(sqrt|root)$/.test(x.kids.at(-1)?.type) ? { ...x, kids: [...x.kids.slice(0, -1), { ...x.kids.at(-1), hasEnd: true }] } : x);
/** Whether what stands behind a short fraction or root would sound like more of it: "1 over 3 x", "the square root of 2 x". */
const isFactor = (list, i) => {
  const x = list[i];
  // the next cell of a line may begin with =
  if (x?.type === 'mrow' && !x.fenced && x.kids.length) return isFactor(x.kids, 0);
  // ]_0^1 closes, \sum_i goes on
  if (/^m(sub|sup|subsup|under|over|underover)$/.test(x?.type) && x.base?.type === 'mo') return isFactor([x.base], 0);
  if (x?.text === '/' && list[i - 1]?.type !== 'mfrac') return true;
  if (x?.type !== 'mo' || /^[\p{L}\p{N}]$/u.test(x.text)) return !!x && !['mtext', 'mspace'].includes(x.type);
  // a bar opens when those before it are in pairs
  if (/^[|∣‖∥⦀]$/.test(x.text)) return bars(list)[i] % 2 === 0;
  return /^[#([{⟨⌊⌈⟦⟪⦃⦇⌜∂∇∫∬∭∮∑∏√]$/.test(x.text);
};
/** The same of a sum: "1 over 3 plus x" is also said of 1/(3 + x). */
const goesOn = (list, i) => isFactor(list, i) || /^[+−±∓×·⋅∗⊗⊕∧□-]$/.test(list[i]?.text || '') || (list[i]?.type === 'mtext' && !list[i].number && (/^\p{L}/u.test(list[i].text) || (/^\s*\p{L}+\s*$/u.test(list[i].text) && (list[i + 1]?.text === '(' || list[i + 1]?.fenced))));
/** The 0/1 of a loss that is one of both, which nobody divides. */
const isZeroOne = (list) => list.length === 3 && list[1].text === '/' && list[0].type === 'mn' && list[2].type === 'mn' && /^(01|10)$/.test(list[0].text + list[2].text);
/** A letter, with an accent or scripts or without, to which a script on its left may belong. */
const isOwner = (x) => { const y = SCRIPTS.test(x?.type) ? x.base : x; const z = y?.type === 'mover' && y.accent ? y.base : y; return z?.type === 'mi' && [...z.text].length === 1; };
const SCRIPTS = /^m(sub|sup|subsup)$/;
const isEmptyBase = (x) => !x.base || (x.base.type === 'mrow' && !x.base.kids.length);
/** The derivative of a letter: a dot above it. */
const isDotted = (x) => x?.type === 'mover' && x.accent && /^[˙\u0307]$/.test(x.script?.text || '') && isSimple(x.base);
/** The words of the scripts of a letter; none for a prime or a star. */
const scriptsOf = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) ? [...scriptsOf(x.base), ...[x.script, x.low, x.high].filter((y) => y && !isMark(y)).map(words)] : []);
/** The letter below scripts. */
const stemOf = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) ? stemOf(x.base) : x);
/** Whether a big ∏ or ∐ stands between two capitals with one more below it, which the second does not name again. */
function isJoinedOver(x, list, i) {
  const [before, after] = [-1, 1].map((step) => besideBlanks(list, i, step));
  const isThing = (k) => /^\p{Lu}$/u.test((stemOf(k)?.text || '').normalize('NFKC'));
  const next = after && list[list.indexOf(after) + 1];
  return isThing(before) && isThing(after) && isThing(x.script) && stemOf(after).text !== x.script.text && (!next || next.type === 'mspace' || (next.type === 'mo' && next.text !== '('));
}
/** The words of one thing in a row, which may need an end when something follows. */
/** Whether the arrow at `i` leads from one equation to the next: t′ = 0 → t = 0, and γx′ → x′ = x/γ. */
function leadsOn(list, i) {
  const isEnd = (k) => /^[,;:∶]$/.test(k.text || '') || k.type === 'mtext' || /^[→⟶]$/.test(k.text || '');
  const [before, after] = [list.slice(Math.max(0, i - WIDEST), i).reverse(), list.slice(i + 1, i + WIDEST)].map((side) => { const end = side.findIndex(isEnd); return side.slice(0, end < 0 ? undefined : end).filter((k) => k.type !== 'mspace'); });
  const has = (side, sign) => side.some((k) => k.type === 'mo' && k.text === sign);
  // a ≤ b → c ≤ a: one statement and another
  if ([before, after].every((side) => side.slice(1).some((k) => /^[<>≤≥⩽⩾]$/.test(k.text || '')))) return true;
  if (after.findIndex((k) => k.text === '=') < 1) return false;
  const near = list.slice(Math.max(0, i - WIDEST), i);
  // R(x,y) ∧ R(x,z) → y = z
  if (near.some((k) => /^[∧∨∀∃¬]$/.test(k.text || ''))) return true;
  if (has(before, '(') || near.some((k) => /^[:∶≔]$/.test(k.text || ''))) return false;
  const letter = (k) => stemOf(k)?.text;
  const from = before.findIndex((k) => k.text === '=');
  // what an integral tends to, q_k → q = m, and the steps n = 3 → n = 2 and F = 9/2 → F′ = 11/2
  if (/^[∫∑]$/.test(letter(after[0]) || '') || (from < 0 && /^m(sub|subsup)$/.test(before.at(-1)?.type) && letter(before.at(-1)) === letter(after[0]))) return false;
  if (from < 0) return before.length > 1 && !before.some((k) => isRelation(k));
  // the last of b = a + b₀ = c is no name of its own
  return !(from + 2 === before.length && letter(before[from + 1]) === letter(after[0]) && !/^m(sup|subsup)$/.test(before[from + 1].type));
}

/** Whether a row says when something tends, "as n → ∞", or that it converges. */
const statesLimit = kept((list) => list.some((k, n) => /^converges\b/.test(k.said || '') || (k.type === 'mtext' && /(?:^|\s)(?:as|when)\s*$/i.test(k.text) && list.slice(n + 1, n + WIDEST).some((y) => /^[→⟶↓↑]$/.test(y.text || '')))));
/** Whether a row has a sign of logic; a ∧ that is told a wedge is none. */
const isOfLogic = kept((list) => list.some((k) => k.type === 'mo' && (/^[∀∃∄¬]$/.test(k.text) || (/^[∧∨]$/.test(k.text) && !k.said))));

/** Whether what stands on both sides of an arrow are things with capitals, functors and brackets around them, of which none is the limit of the other. */
function areObjects(...sides) {
  const [here, there] = sides.map((side) => side.filter((k) => k.type !== 'mspace' && k.text !== '.'));
  const isCapital = (k) => stemOf(k)?.type === 'mi' && !/^(?:Pr|Var|Cov|Re|Im)$/.test(stemOf(k).text) && /^\p{Lu}\p{L}*$/u.test(stemOf(k).text.normalize('NFKC'));
  // 𝒞 and 𝔤 are no numbers
  const isSpace = (side) => side.length === 1 && isCapital(side[0]) && stemOf(side[0]).text.normalize('NFKC') !== stemOf(side[0]).text && /^[\u{1d49c}-\u{1d56b}ℬℰℱℋℐℒℳℛℭℌℑℜℨ]/u.test(stemOf(side[0]).text);
  const isThing = (k) => /^(mi|msub|msup|msubsup|mover|munder|mrow)$/.test(k.type) || /^[()[\],⊕⊗×+⊠∗⋆*/∞]$/.test(k.text || '') || (stemOf(k)?.type === 'mo' && /^[)\]]$/.test(stemOf(k).text));
  const isPrimed = (k) => k?.type === 'msup' && /^[′″‴]+$/.test(k.script.text || '');
  if (![here, there].every((side) => side.length && side.every(isThing) && side.some(isCapital))) return false;
  if (here.length < 2 && there.length < 2 && !isPrimed(here[0]) && !isPrimed(there[0]) && ![here, there].every(isSpace)) return false;
  if (here.length > 1 && /^[PEV\u{1d443}\u{1d438}\u{1d449}]$/u.test(stemOf(here[0])?.text || '') && here[1].text === '(') return false;
  // the letters that count, and the ones with a 0, a c or an ∞ that the other side has without
  const all = (x) => (!x || typeof x !== 'object' ? [] : [x, ...[x.base, x.script, x.low, x.high, ...(x.kids || [])].flatMap(all)]);
  const [from, to] = [here, there].map((side) => side.flatMap(all));
  const counters = from.filter((k) => /^msub(sup)?$/.test(k.type) && isCapital(k)).map((k) => k.script || k.low).filter((k) => /^[nmkjN]$/.test(k?.text || ''));
  if (!from.some((k) => /^m(under|sub)$/.test(k.type) && /^(co)?lim$/.test(k.base?.text || '')) && counters.some((k) => !to.some((y) => y.text === k.text))) return false;
  return !to.some((k) => k.type === 'msub' && /^[0c∞*∗]$/.test(k.script.text || '') && k.base?.type === 'mi' && from.some((y) => y.type === 'mi' && y.text === k.base.text) && !from.some((y) => y.type === 'msub' && y.base?.text === k.base.text));
}

/**
 * Whether what stands before an arrow comes to what stands behind it, as the
 * form shows: x_k → x and U_σ(x) → U(x) lose the index they are counted by,
 * U_a q → q acts less and less, a fraction, a sum or a norm goes to its value
 * and no map leads from it. X_n → X, a capital by itself, may be a map.
 */
function converges(...sides) {
  const [here, there] = sides.map((side) => side.filter((k) => k.type !== 'mspace' && k.text !== '.'));
  if (!here.length || !there.length) return false;
  const letterOf = (k) => (stemOf(k)?.type === 'mi' ? stemOf(k).text : '');
  const isSmall = (k) => /^\p{Ll}$/u.test(letterOf(k).normalize('NFKC'));
  const partsAt = (k) => (/^m(sub|sup|subsup)$/.test(k.type) ? { low: k.type === 'msub' ? k.script : k.low, high: k.type === 'msup' ? k.script : k.high } : {});
  const flat = (x) => (x ? (x.text || '') + ['base', 'script', 'low', 'high', 'top', 'bottom'].map((p) => (x[p] ? `${p[0]}(${flat(x[p])})` : '')).join('') + (x.kids || []).map(flat).join('') : '');
  // y′ → y⁺, from the right; ℕ⁺ → ℕ⁺ is a map
  if (here.length === 1 && there.length === 1 && isSmall(here[0]) && !/^[+−-]$/.test(partsAt(here[0]).high?.text || '') && letterOf(here[0]) === letterOf(there[0]) && !partsAt(there[0]).low && /^[+−-]$/.test(partsAt(there[0]).high?.text || '')) return true;
  // k, and (j) as in n^{(j)}
  const isCounter = (x) => (x?.type === 'mi' && [...x.text].length === 1) || (x?.type === 'mrow' && x.kids.length === 3 && x.kids[0].text === '(' && x.kids[2].text === ')' && isCounter(x.kids[1]));
  // d_k → d_∗
  if (here.length === 1 && there.length === 1 && isSmall(here[0]) && letterOf(here[0]) === letterOf(there[0]) && /^[i-n]$/.test(partsAt(here[0]).low?.text?.normalize('NFKC') || '') && /^[∗*⋆∞]$/.test(partsAt(there[0]).low?.text || '') && flat(partsAt(here[0]).high) === flat(partsAt(there[0]).high)) return true;
  /** Whether `a` is `b` with one more index. */
  const isIndexed = (a, b) => {
    if (!letterOf(a) || letterOf(a) !== letterOf(b)) return false;
    const [mine, its] = [partsAt(a), partsAt(b)];
    return [['low', 'high'], ['high', 'low']].some(([lost, kept]) => isCounter(mine[lost]) && !its[lost] && flat(mine[kept]) === flat(its[kept]));
  };
  if (here.length === there.length) {
    const other = here.map((k, n) => (flat(k) === flat(there[n]) ? '' : isIndexed(k, there[n]) ? 'i' : 'x')).join('');
    const held = here.filter((k) => letterOf(k) && !isIndexed(k, there[here.indexOf(k)]));
    if (/^i+$/.test(other) && (here.some(isSmall) || (here.length > 1 && held.length > 0 && held.every(isSmall)) || (here.length > 1 && here.some((k) => k.type === 'mn')))) return true;
  }
  if (here.length > 1 && here.length < 5 && there.length === 1 && isSmall(there[0]) && flat(here.at(-1)) === flat(there[0]) && isCounter(partsAt(here[0]).low)) return true;
  // −(log v)/n → λ, ‖f_n‖ → c and ∑ c_n y → ∑ c y; G/H → K is a map, and so are B|_X → Z and ⟨a/p⟩ → …, a generator to its image
  const isReckoned = (k) => (k.type === 'mfrac' && !isRule(k) && ![k.top, k.bottom].every((y) => /^\p{Lu}/u.test(letterOf(y)))) || /^[∫∬∭∮∑‖∥⦀]$/.test((/^m(under|over|underover)$/.test(k.type) ? k.base : stemOf(k))?.text || '') || /^(log|ln|exp|det|sup|inf|max|min|lim)$/.test(letterOf(k));
  const signAt = (n) => (stemOf(here.at(n))?.type === 'mo' ? stemOf(here.at(n)).text : '');
  const isInBars = here.length > 2 && [0, -1].every((n) => /^[|∣]$/.test(signAt(n)));
  const isStatement = here.some((k) => /^[∀∃∄¬∧∨⇒⟹]$/.test(stemOf(k)?.text || '') || (isRelation(k) && k.text !== '='));
  if ((isInBars || (here.some(isReckoned) && !/^[⟨{]$/.test(signAt(0)))) && !isStatement && !areObjects(here, there)) return true;
  // M_n(ω) → ℙ{ω = 1}, a chance, and c_i(t) → {…, one value or the other
  if (/^(𝔼|Var|Cov)$/u.test(letterOf(there[0])) || (/^(ℙ|Pr)$/u.test(letterOf(there[0])) && /^[{[]$/.test(there[1]?.text || ''))) return true;
  return here.length > 1 && there[0].text === '{' && there.some((k) => k.type === 'mtable' || k.kids?.some((y) => y.type === 'mtable'));
}

const isLimit = (k) => /^(?:co)?lim(?:\s?sup|\s?inf)?$|^(?:sup|inf|max|min)$/.test((k?.type === 'mi' ? k : /^m(under|over|sub)$/.test(k?.type) ? k.base?.type === 'mover' || k.base?.type === 'munder' ? k.base.base : k.base : null)?.text || '');
const isBigSign = (k) => /^[∑∏∐⨿∫∬∭∮⋃⋂⨆⨁⨂⋀⋁]$/.test((/^m(under|over|underover|sub|sup|subsup)$/.test(k?.type) ? k.base : k)?.text || '');
/** Whether a small letter begins what stands before the arrow, s(x) → lim s, `isIndexed`: more than that letter; null for a map f : X → lim X_i, which leads "from X to" it. */
function isValueBefore(list, i, isIndexed = false) {
  let from = i;
  while (from > 0 && !/^[:∶,;]$/.test(list[from - 1].text || '') && !isRelation(list[from - 1])) from--;
  if (/^[:∶]$/.test(list[from - 1]?.text || '')) return null;
  const [first, ...more] = list.slice(from, i).filter((k) => k.type !== 'mspace');
  if (isIndexed && /^m[in]$/.test(first?.type) && !more.length) return false;
  return /^m(frac|n|sqrt)$/.test(first?.type) || /^[|∣‖∥∫∑]$/.test(stemOf(first)?.text || '') || /^\p{Ll}$/u.test((stemOf(first)?.text || '').normalize('NFKC'));
}

/** The word of an arrow before a limit or a sum, where "to the liminf" would be a power, or '': f → ∫ f alone may be a map. */
function beforeLimit(list, i) {
  if (!/^[→⟶]$/.test(list[i]?.text || '') || list[i].said) return '';
  const next = list[nextHeard(list, i)];
  if (!isLimit(next) && !isBigSign(next)) return '';
  const isValue = isValueBefore(list, i, isBigSign(next));
  return isValue === null ? '' : isValue ? 'goes to' : 'right arrow';
}

const leadsToSum = kept((list) => list.some((k, n) => n && beforeLimit(list, n) === 'right arrow'));

/**
 * Whether → or ⟶ at `i` tells what something tends to by its form alone: N → ∞,
 * x → 0, p → 1/2. x → x₀ and A → B may be a limit, a step or a map, f : X → 0
 * is a map, and what goes on, A → B → 0, says the same at each arrow.
 */
function tends(list, i) {
  const isLimits = (k) => /^m(under|over|underover)$/.test(k?.type);
  const goal = list[/^[−+-]$/.test(list[i + 1]?.text) ? i + 2 : i + 1];
  if (!goal) return false;
  // a number, a fraction, a root or infinity is what something tends to; where it is a letter or a thing the arrow may be a map, and the words of the paper tell (tellLimits in paper.js)
  const isValue = /^m(n|frac|sqrt|root)$/.test(goal.type) || (goal.type === 'msup' && goal.base?.type === 'mn') || (goal.text === '∞' && !/^m(i|sub|sup|subsup)$/.test(list[list.indexOf(goal, i) + 1]?.type));
  // the step (3 → 2) from one number to another
  if (goal.type === 'mn' && goal === list[i + 1] && list[i - 1]?.type === 'mn' && (i === 1 || /^[([{,;]$/.test(list[i - 2]?.text || ''))) return false;
  // what stands beside the arrow up to a comma, a relation, words as in h → 0 as t → ∞, or the bracket around it
  const ends = (k) => /^[,;:∶]$/.test(k.text || '') || (k.type === 'mtext' && /\p{L}{2}|,/u.test(k.text)) || (isRelation(k) && k.text !== '=') || isRelation(k.base);
  const edge = (step) => {
    let depth = 0;
    for (let k = i + step, n = 0; list[k] && n < WIDEST; k += step, n++) {
      // [ω₁]² ends a bracket too
      const sign = stemOf(list[k])?.type === 'mo' ? stemOf(list[k]).text : '';
      if (/^[([{⟨]$/.test(sign)) depth += step; else if (/^[)\]}⟩]$/.test(sign)) depth -= step;
      if (depth < 0) return k;
      if (!depth && ends(list[k])) return k;
    }
    return -1;
  };
  const [from, to] = [edge(-1), edge(1)];
  // □φ → φ is a statement
  if (list.slice(Math.max(0, i - WIDEST), i + WIDEST).some((k) => k.type === 'mo' && /^[□◇◊♢¬⊢⊨]$/.test(k.text))) return false;
  const isArrow = (k) => /^[→⟶]$/.test((k?.base || k)?.text || '');
  // λ → λ/h² → 0 tends, A → B → 0 is a sequence of maps
  const isEnd = (k) => k?.type === 'mn' || k?.text === '∞';
  const holds = (x, text) => x?.text === text || [x?.base, x?.top, x?.bottom, ...(x?.kids || [])].some((y) => y && holds(y, text));
  const first = list.find((k) => k.type !== 'mspace');
  if ((isArrow(list[from]) || isArrow(list[to])) && list.length < WIDEST && isEnd(list.at(-1)) && first?.type === 'mi' && /^[^\p{Lu}]$/u.test(first.text) && isArrow(list[list.indexOf(first) + 1]) && list.slice(list.indexOf(first) + 2, -2).some((k) => holds(k, first.text))) return true;
  if (isArrow(list[from]) || isArrow(list[to])) return false;
  // id : G → G, whatever converges behind it; in {x_n : x_n → 0} the colon says "such that"
  if (from > 0 && /^[:∶]$/.test(list[from].text || '') && list[from].said !== 'such that') return false;
  // b ≥ ψ(n) = L(n) → ∞, and lim g(v) → c: no map leads there, and a limit is none
  if (goal.text === '∞' && isValue && !/^[:∶]$/.test(list[from]?.text || '')) return true;
  // lim_{n ≥ 0} Y_n → Y_m is the map from a limit of spaces
  if (isLimits(list[from + 1]) && /^lim( ?(inf|sup))?$/.test(list[from + 1].base.text?.trim() || '') && holds(list[from + 1].script || list[from + 1].low, '→')) return true;
  // ∫ f_n → ∫ f: no map leads to an integral or a sum; f_n → f as n → ∞ says it itself
  if (/^[∫∑]$/.test((/^m(under|over|underover)$/.test(goal.type) ? goal.base : stemOf(goal))?.text || '') || statesLimit(list)) return true;
  if (converges(list.slice(from + 1, i), list.slice(i + 1, to < 0 ? undefined : to))) return true;
  if (!isValue) return false;
  // t → 1/t puts one for the other
  const own = list.slice(from + 1, i).filter((k) => k.type !== 'mspace');
  if (own.length === 1 && own[0].type === 'mi' && list.slice(i + 1, to < 0 ? undefined : to).some((k) => holds(k, own[0].text))) return false;
  // 0 < α_k → 1, one letter and a number
  if (/^[<>≤≥⩽⩾]$/.test(list[from]?.text || '') && from === i - 2 && goal.type === 'mn') return true;
  // μ(A) ≲ δ^{2−a} → 0
  if (/^[<≤⩽≲≪=]$/.test(list[from]?.text || '') && list[i + 1].text === '0') return true;
  // I : Var(α) → {0, 1} is a map
  const [mean, open] = list.slice(from + 1, i).filter((k) => k.type !== 'mspace');
  if (/^[)\]]$/.test(list[i - 1]?.text || '') && !/^[:∶]$/.test(list[from]?.text || '') && /^(𝔼|Var|Cov|Pr)$/u.test(stemOf(mean)?.text?.trim() || '') && /^[([]$/.test(open?.text || '')) return true;
  if (list.slice(from + 1, i).some((k) => /^[∫∬∭∮]$/.test(stemOf(k)?.text || ''))) return true;
  // u : (x, t) ∈ Ω → u(x, t)
  if (from >= 0 && list[from].type !== 'mtext' && !/^[,;([{⟨]$/.test(list[from].text || '')) return false;
  return true;
}
/** Whether a letter, no word, is in a script. */
const holdsLetter = (x) => (x?.type === 'mi' && !x.mark && [...x.text].length === 1) || !!x?.kids?.some(holdsLetter);
const isSlash = (x) => x?.type === 'mo' && x.text === '/' && (!x.said || x.said === 'over');
/** Whether a fraction is added to what stands before it, or divided: "x plus 1 over x" would be (x + 1)/x as well. */
const isAdded = (list, i) => {
  if (list[i]?.type !== 'mfrac' || !list[i].bar) return false;
  const before = (from) => { let k = from - 1; while (k >= 0 && list[k].type === 'mspace') k--; return k; };
  const sign = before(i);
  const last = list[sign < 0 ? -1 : before(sign)];
  // (a/b)/(c/d) and a/(b/c): "a over b over c" would be each of them
  if (isSlash(list[sign]) || isSlash(besideBlanks(list, i, 1))) return true;
  return /^[+−±∓-]$/.test(list[sign]?.text || '') && !!last && last.type !== 'mtext' && (last.type !== 'mo' || /^[)\]}⟩!|∣‖∞…⋯%]$/.test(last.text));
};
/** The next thing before or behind the place `i` that is no blank. */
const besideBlanks = (list, i, step) => { let k = i + step; while (list[k]?.type === 'mspace') k += step; return list[k]; };
/** 1½ and 1 · ½ set with a line: "1 1 over 2" would be 11/2, and "1 dot 1 over 2" 1.1/2. */
const isBehindNumber = (list, i) => {
  if (list[i]?.type !== 'mfrac' || !list[i].bar || edge(list[i].top)?.type !== 'mn') return false;
  const last = besideBlanks(list, i, -1);
  return (/^[·⋅.]$/.test(last?.text || '') ? besideBlanks(list, list.indexOf(last, Math.max(0, i - WIDEST)), -1) : last)?.type === 'mn';
};
/** ψ times u/v: "psi u over v" would be ψu/v as well. */
function isBehindFactor(list, i) {
  if (list[i]?.type !== 'mfrac' || !list[i].bar) return false;
  let at = i - 1;
  while (list[at]?.type === 'mspace' && !wordsOrNone(list[at])) at--;
  const last = list[at];
  if (!last || /^m(space|text)$/.test(last.type)) return false;
  if (last.type === 'mo') return /^[)\]}⟩⌋⌉!]$/.test(last.text) || (/^[|∣‖∥]$/.test(last.text) && bars(list)[at] % 2 === 1);
  return stemOf(last)?.type !== 'mo' && !/(?:^| )(?:of|mod)$/.test(words(last));
}
/** What an index before it could seem to hold as well: a letter or a number, with or without scripts of its own. */
const isLetterOrNumber = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) ? !isEmptyBase(x) && isLetterOrNumber(x.base) : x?.type === 'mn' || (x?.type === 'mi' && !x.operator && [...x.text].length === 1));
/** 48 + 48/2: "48 plus 48 over 2" would be (48 + 48)/2 as well. */
function hasSlashBehindSum(list) {
  const isSum = [false];
  let last = null;
  for (const x of list) {
    if (x.type === 'mspace') continue;
    const sign = x.type === 'mo' ? x.text : stemOf(x)?.type === 'mo' ? stemOf(x).text : '';
    if (/^[([{⟨]$/.test(sign)) isSum.push(false);
    else if (/^[)\]}⟩]$/.test(sign)) { if (isSum.length > 1) isSum.pop(); }
    else if (x.type === 'mo') {
      if (x.text === '/' && !x.said && isSum.at(-1)) return true;
      if (isRelation(x) || /^[,;:∶]$/.test(x.text)) isSum[isSum.length - 1] = false;
      else if (/^[+−±∓-]$/.test(x.text) && last && last.type !== 'mtext' && (last.type !== 'mo' || /^[)\]}⟩!|∣‖∞…⋯%]$/.test(last.text))) isSum[isSum.length - 1] = true;
    }
    last = x;
  }
  return false;
}

/**
 * Whether each / of a row is a slash: in 0/1, and where "over" would be told of
 * more than stands behind it: "a over b c" is a fraction with b c below. All
 * of a row are of a kind, "1 slash p plus 1 over q" is none. The answer is kept
 * while the row is said.
 */
const slashes = new WeakMap();
function saysSlash(list) {
  if (!slashes.has(list)) slashes.set(list, isZeroOne(list) || list.some((k, n) => k.text === '/' && list[n + 1]?.text === '/') || hasSlashBehindSum(list) || list.some((k, n) => k.text === '/' && !k.said && list[n + 1]?.type !== 'mo' && goesOn(list, n + 2)));
  return slashes.get(list);
}
/** The nom of y^{nom} − 0.015. */
const isRaisedWord = (k) => !!k?.upper && (k.type === 'mi' || k.type === 'mtext') && /^\s*\p{L}{2,}\s*$/u.test(k.text);
/** ρ^s − 1: without its end the index would be heard as s − 1. */
const isRaisedLetter = (x) => /^m(sup|subsup)$/.test(x?.type) && !x.said && (holdsLetter(x.script || x.high) || isRaisedWord(x.script || x.high));
/** (4m)^n n^{−3/2} and x^k 2^j: a number, the letter above once more or another that counts would be heard as more of what stands above. */
const runsOn = (x, next) => {
  const above = [x.script || x.high].map((y) => (y?.type === 'mrow' && y.kids.length === 1 ? y.kids[0] : y))[0];
  const first = SCRIPTS.test(next?.type) ? next.base : next;
  if (above?.type !== 'mi' || [...above.text].length > 1) return false;
  return first?.type === 'mn' || (first?.type === 'mi' && !first.operator && (first.text === above.text || (!above.upper && !(x.script || x.high).upper && [above, first].every((y) => /^[i-npqrst]$/.test(y.text.normalize('NFKC'))))));
};
const isBeforeSum = (x, next, after) => isRaisedLetter(x) && ((/^[+−±∓-]$/.test(next?.text || '') && next.said !== 'dash') || runsOn(x, next)
  // B^j d^k + 1: one end heard behind the k would be that of all since the j
  || ((x.script || x.high).upper && isRaisedLetter(next) && !!(next.script || next.high).upper && isBeforeSum(next, after)));
/** φ^a ∇_ν φ^a + 1: an end behind the second alone would be that of all since the first. */
const endsWithProduct = (list, i) => {
  if (!isRaisedLetter(list[i]) || !(list[i].script || list[i].high).upper) return false;
  for (let k = i + 1; k < Math.min(list.length, i + WIDEST) && /^m(i|n|sub|sup|subsup|space)$/.test(list[k].type); k++) if (isRaisedLetter(list[k]) && (list[k].script || list[k].high).upper && isBeforeSum(list[k], list[k + 1], list[k + 2])) return true;
  return false;
};
/** Whether what follows a signed exponent could be heard as more of it: a letter or a function behind −z, a function alone behind −2, as m^{−1} s^{−1} and 10^{−3} x are read by everybody. */
const isNamed = (x) => (x?.type === 'mtext' && /^\s*(?:log|ln|exp|sin|cos|tan|sinh|cosh|tanh)\s*$/.test(x.text)) || x?.type === 'mi' && (!!x.operator || (/^(log|ln|lg|exp|sin|cos|tan|sinh|cosh|tanh)$/.test(x.text)));
function endsUnheard(script, next) {
  if (script?.type !== 'mrow' || script.kids.length !== 2 || !/^[−+-]$/.test(script.kids[0].text || '') || script.mark) return false;
  const [, of] = script.kids;
  const stemmed = stemOf(next);
  if (isNamed(stemmed)) return of.type === 'mn' || of.type === 'mi';
  return of.type === 'mi' && [...of.text].length === 1 && stemmed?.type === 'mi' && !stemmed.upright && [...stemmed.text].length === 1;
}
/** The sign of an element: H, Li, U, with its charge or its number. */
const isElement = (x) => { const y = stemOf(x); return (y?.type === 'mi' || y?.type === 'mtext') && (y.type === 'mtext' || !!y.upright) && /^[A-Z][a-z]?$/.test(y.text.trim()); };
/** The n of ¹₀n. */
const isParticle = (x) => { const y = stemOf(x); return (y?.type === 'mtext' || (y?.type === 'mi' && !!y.upright)) && /^[npeγαβ]$/.test(y.text.trim()); };
/** The h of ᵗh v: "the transpose of h v" would be that of the product. */
const isTransposedFactor = (list, i) => isOwner(list[i]) && (isLetterOrNumber(list[i + 1]) || list[i + 1]?.text === '(');
/**
 * A power of one sign before what could be heard as more of it: e^ν(1 + 2h) is
 * "e to the power nu end power open paren", and so is r^k s. Of a pause alone
 * readers were never sure. Nobody hears x^{−1}y as x^{−y}, nor 10⁵ K so. ''
 * where nothing need be said.
 */
function withEndOfPower(x, list, i) {
  if (!/^m(sup|subsup)$/.test(x?.type) || x.said || isEmptyBase(x)) return '';
  const above = words(x.script || x.high);
  // 10^{12} m is no 10^{12m}; before K, eV and cm nobody hears a factor
  const isBeforeShortUnit = () => {
    const next = list[nextHeard(list, i)];
    const unit = next?.type === 'mrow' ? edge(next) : next?.type === 'mfrac' ? next.top : next;
    return x.base.type === 'mn' && /^\s*[a-z]\s*$/.test((stemOf(unit)?.text || '').normalize('NFKC'));
  };
  if ((above === 'minus 1' && !isPastInverse(x, list, i)) || above === 'infinity' || !words(x).endsWith(` to the ${above}`) || (!goesOnWith(x, list, i) && !leadsToEnd(list, i) && !isBeforeDot(list, i) && !isBeforeShortUnit())) return '';
  return words({ ...x, hasEnd: 'sum' });
}
/** (k + 1)^{−1} d^k and x^{−1}|y| have more behind the 1 than the x^{−1}y everybody knows: what is told of the next power, or a bar, may be one with it. */
function isPastInverse(x, list, i) {
  const next = list[nextHeard(list, i)];
  const isOfSeveral = /^[)\]}]$/.test((x.base?.type === 'mrow' ? x.base.kids.at(-1) : x.base)?.text || '');
  const high = /^m(sup|subsup)$/.test(next?.type) ? next.script || next.high : null;
  return /^[|∣‖∥]$/.test((next?.type === 'mrow' ? edge(next) : next)?.text || '') || (isOfSeveral && /^m(i|sub|sup|subsup)$/.test(next?.type || '')) || (!!high && !isMark(high) && words(high) !== 'minus 1');
}
/** 10⁵ · 2ⁿ would be heard as 10^{5·2ⁿ}; × is left out, since ℝⁿ × ℝᵐ is read by everybody. */
function isBeforeDot(list, i) {
  const dot = besideBlanks(list, i, 1);
  return dot?.type === 'mo' && /^[·⋅]$/.test(dot.text) && /^m(n|i|sub|sup|subsup)$/.test(besideBlanks(list, list.indexOf(dot, i), 1)?.type || '');
}
/** M_G ∖ T would be heard as M_{G∖T}, but A_1 ∖ B by nobody as A_{1∖B}, nor D_i ∖ {0}. */
function isBeforeSetMinus(list, i) {
  const x = list[i];
  const sign = besideBlanks(list, i, 1);
  return /^[∖⧵]$/.test(sign?.text || '') && (!sign.said || sign.said === 'set minus') && holdsLetter(x.type === 'msubsup' ? x.high : x.script) && /^m(i|sub|sup|subsup)$/.test(besideBlanks(list, list.indexOf(sign, i), 1)?.type || '');
}
/** Whether a slash divides what stands at `i` and it needs its end: a_i/b and e^λ/t, but not 10³⁸/cm³, nor x₁/x₂, which nobody hears otherwise. */
function isBeforeSlash(list, i) {
  const x = list[i];
  if (SCRIPTS.test(x?.type) && isBeforeSetMinus(list, i)) return true;
  const slash = besideBlanks(list, i, 1);
  if (slash?.text !== '/' || (slash.said && slash.said !== 'slash') || isElement(x) || (x.base?.text === '10' && (x.script || x.high)?.type === 'mn')) return false;
  const below = besideBlanks(list, list.indexOf(slash, i), 1);
  if (!below || below.type === 'mtext' || below.isUnit || stemOf(below)?.isUnit) return false;
  const isNumbered = (k) => k.type === 'msub' && k.script.type === 'mn' && isOwner(k) && !k.said;
  return !(isNumbered(x) && isNumbered(below) && !needsItsEnd(list, list.indexOf(below, i)));
}
/** The m, g and cm of 10⁵ m, typed without \mathrm or as text, H/m, and M_⊙, but not the w of 10^{−4} w nor r_S. */
const isUnitInItalics = (x, list, at) => {
  const nameOf = (k) => (/^m(i|text)$/.test(stemOf(k)?.type) ? stemOf(k).text.trim() : '');
  if (!nameOf(x)) return false;
  if (x.type === 'msub' || x.type === 'msubsup') return /^[⊙☉]$/.test((x.script || x.low).text || '');
  return UNIT_NAMES.test(nameOf(x)) || (/^[cknμGMT]$/.test(nameOf(x)) && /^(?:[mgsV]|eV|pc|Hz)$/.test(nameOf(list[at + 1]))) || (/^[A-Z]$/.test(nameOf(x)) && list[at + 1]?.text === '/' && UNIT_NAMES.test(nameOf(list[at + 2])));
};
/** N_s − 1 where the formula has an N_{s−1} as well: whether the 1 is below, "N sub s minus 1" says to nobody. */
function hasLongerTwin(x, list, i) {
  const sign = list[nextHeard(list, i)];
  if (x.type !== 'msub' || !isOwner(x) || !isShort(x.script) || sign?.type !== 'mo' || !/^[+−-]$/.test(sign.text) || !whole) return false;
  const [base, below] = [words(x.base), words(x.script)];
  const isTwin = (y) => /^m(sub|subsup)$/.test(y?.type) && !y.said && isOwner(y) && (y.script || y.low)?.type === 'mrow' && (y.script || y.low).kids.length > 2 && (y.script || y.low).kids[1].text === sign.text && words((y.script || y.low).kids[0]) === below && words(y.base) === base;
  const holds = (y) => !!y && (isTwin(y) || partsOf(y).some(holds));
  return holds(whole);
}
/** What stands behind the script at `i` and could be heard as more of it, and whether it opens a bracket; null for a sign, a unit, a word of the text. */
function goesOnWith(x, list, i) {
  let at = i + 1;
  while (list[at]?.type === 'mspace' && !wordsOrNone(list[at])) at++;
  const next = list[at];
  // a wide blank that is told as a pause parts them already
  if (!next || next.said === '' || next.type === 'mspace') return null;
  const first = next.type === 'mrow' ? edge(next) : next;
  // T^a_b, whose index hangs behind, and a sign with something above it
  if (/^m(sub|sup|subsup)$/.test(first?.type) && isEmptyBase(first)) return { opens: false, hangs: true };
  if (/^m(under|over|underover)$/.test(first?.type) && first.base?.type === 'mo' && !takesLimits(first.base)) return null;
  const letter = stemOf(first);
  // also (…)^a, |x| and ‖x‖, but not what is given behind a bar
  const sign = letter?.type === 'mrow' ? edge(letter) : letter;
  const isPaired = () => { for (let k = at + 1; k < Math.min(list.length, at + WIDEST); k++) if (list[k].pair === first.pair) return true; return false; };
  // ‖·‖, whose dot begins nothing, is no pair to the rest
  const isOfDot = () => {
    const [within, from] = first === next ? [list, at] : [next.kids, 0];
    const dot = nextHeard(within, from);
    return /^[|∣‖∥]$/.test(sign.text) && /^[·⋅∙•]$/.test(within[dot]?.text || '') && stemOf(within[nextHeard(within, dot)])?.text === sign.text;
  };
  if (sign?.type === 'mo' && (/^[([{⟨⌊⌈⟦]$/.test(sign.text) || (first === next && !!first.pair && isPaired()) || isOfDot())) return { opens: true };
  // 10⁴ ε/D is no 10^{4ε/D}
  if (letter?.type === 'mfrac') return { opens: false };
  // a word of the text, a unit, and the power of ten of a number: 10⁵ K, 10⁶ M_⊙, cm⁻² s⁻¹, 10^{−24} g/cm³
  if (!first || first.isUnit || letter.isUnit || first.type === 'mtext') return null;
  // a_i mod n, and the sum of modules, whose words nobody takes for a factor
  if ((letter.type === 'mi' && /^(?:mod|with|and|or|for|if|where|on|in)$/.test(letter.text)) || (first.base?.text || first.text) === '⨁') return null;
  const isUpright = (y) => y?.type === 'mi' && !!y.upright && !y.operator;
  if (isUpright(letter) && (UNIT_NAMES.test(letter.text) ? letter.text.length > 1 || isUpright(stemOf(x)) || stemOf(x)?.type === 'mn' : false)) return null;
  if (x.base?.type === 'mn' && /^(?:minus )?[\d.]+$/.test(words(x.script || x.high)) && (isUpright(letter) || (x.base.text === '10' && isUnitInItalics(first, list, at)))) return null;
  return letter.type !== 'mo' || takesLimits(letter) ? { opens: false } : null;
}
/** r^{k + x^n} s: "r superscript k plus x superscript n end superscript s" would be r^k + x^n s as well; b_{0 + b_1} x is no b_0 + b_1 x. */
function endsWithShort(script, isBelow) {
  const kids = script.type === 'mrow' && !script.fenced ? script.kids.filter((k) => k.type !== 'mspace') : [];
  const last = kids.length > 1 && !kids.at(-1).said ? kids.at(-1) : null;
  const inner = isBelow ? (last?.type === 'msub' && last.script) || (last?.type === 'msubsup' && isMark(last.high) && last.low) : /^m(sup|subsup)$/.test(last?.type) && (last.script || last.high);
  return !!inner && (isBelow || !!inner.upper) && !inner.isLong && (inner.type !== 'mo' || (isBelow && isLoneSign(inner))) && isShort(inner);
}
/** b_j in a_i b_j, also b_j². */
const isIndexed = (x) => (x?.type === 'msub' || (x?.type === 'msubsup' && (x.high.type === 'mn' || isMark(x.high)))) && !x.said && isOwner(x) && !(x.base.operator || takesLimits(x.base));
/** φ^a in ∂_μ φ^a, told "phi superscript a", and φ_j^a. */
const isRaisedIndex = (x) => { const high = /^m(sup|subsup)$/.test(x?.type) && (x.high || x.script); return !!high && !!high.upper && high.type !== 'mo' && !x.said && isOwner(x) && !(x.base.operator || takesLimits(x.base)) && !lettersIn(high).some((k) => k.upright && [...k.text].length > 1); };
/** ∂_μ and ∇_μ, whose index nobody takes for a product: of a coefficient, λ_n t^α, readers would. */
const isDerivative = (x) => { const letter = x?.type === 'msub' && (x.base?.type === 'mover' && x.base.accent ? x.base.base : x.base); return !!letter && (/^[∂∇D𝐷𝐃𝒟]$/u.test(letter.text || '')); };
/** ∇_X E_i, L_E ∂_i and ∇_𝐚 f_i, along a field and not a coordinate: ∇_{X E_i} is as likely to the ear. */
const isAlongField = (x) => { const letter = x?.type === 'msub' && x.base; return !!letter && x.script.type === 'mi' && (letter.text === '∇' || /^[ℒ𝓛𝒟𝓓]$/u.test(letter.text || '')) && (/^\p{Lu}$/u.test(plainText(x.script)) || !/^\p{Script=Latin}$|^\p{Script=Greek}$/u.test(x.script.text) || /bf|bi/.test(x.script.face || '')); };
/** What nobody takes into an index of one sign before it: a sum, a root, a sine. */
const startsAnew = (x) => /^m(sqrt|root)$/.test(x?.type) || takesLimits(/^m(sub|sup|subsup|under|over|underover)$/.test(x?.type) ? x.base : x) || isNamed(stemOf(x));
/** The next thing behind `i` that is heard: a blank that is told as a pause is one. */
const nextHeard = (list, i) => { let at = i + 1; while (list[at]?.type === 'mspace' && !wordsOrNone(list[at])) at++; return at; };
/** x_1 ⋯ x_n y: the one end behind x_n would be heard as that of all since the first. */
function leadsToEnd(list, i) {
  const dots = nextHeard(list, i);
  if (list[dots]?.type !== 'mo' || !/^[…⋯]$/.test(list[dots].text)) return false;
  const last = nextHeard(list, dots);
  return list[last]?.type === list[i].type && !list[last].said && !isEmptyBase(list[last]) && needsItsEnd(list, last);
}
/** Whether the letter with an index at `i` needs the end of it said, whatever stands before it. */
const needsItsEnd = (list, i) => isBeforeSlash(list, i) || !(goesOnWith(list[i], list, i)?.opens ?? true);
/** Whether what stands behind the index at `i` can say that it has ended. */
const isLinked = (list, i) => { const next = list[nextHeard(list, i)]; return (isIndexed(next) && !isAlongField(list[i])) || (isRaisedIndex(next) && isDerivative(list[i])); };
/** a_i x and a_{ij} x, both told with "end sub": then a_i b_j beside them, without one, would be heard as a_{i b_j}. */
const saysItsEnd = (list, i) => { const x = list[i]; return x.type === 'msub' && !x.said && !isEmptyBase(x) && isOwner(x) && !isLoneSign(x.script) && goesOnWith(x, list, i)?.opens === false && (!isShort(x.script) || !!withEndOfScript(x, list, i)); };
/** The formula that is being told, and whether one of the indices in its lines needs an end that others there would not: then all of them have it. */
let whole = null;
let needsEnds = null;
function hasOneThatNeedsIt() {
  if (needsEnds !== null) return needsEnds;
  needsEnds = false;
  const isPlainIndex = (x) => x.type === 'msub' && !x.said && !isEmptyBase(x) && !takesLimits(x.base) && !!x.script && !x.script.isLong && x.script.type !== 'mo' && isShort(x.script);
  const visit = (x) => {
    if (!x || needsEnds) return;
    const list = x.kids || [];
    for (let i = 0; i < list.length && !needsEnds; i++) if (isLinked(list, i) ? isPlainIndex(list[i]) && !isHeardWithoutEnd(list, i) : saysItsEnd(list, i)) needsEnds = true;
    // not in what stands above or below something
    for (const y of [...list, ...(x.rows || []).flat(), x.top, x.bottom, x.base]) visit(y);
  };
  visit(whole);
  return needsEnds;
}
/**
 * Whether the index at `i` is heard to its end without a word: in a_i b_j the
 * second "sub" says it, in ∂_μ φ^a "superscript", in a_i ∑_k b_k the sum. Not
 * in a_i b_j x nor in a_i b_j + c_k x, where the one end that is said would be
 * heard as that of i b_j, so that all have their ends or none. A script that
 * holds i b_j says where it begins and ends (holdsChain). In x^i y^j readers
 * did hear x^{i y^j}: what stands above keeps its end.
 */
function isHeardWithoutEnd(list, i) {
  if (limits || raised) return false;
  const next = nextHeard(list, i);
  let isChain = true;
  for (let k = next; k < i + WIDEST; k = nextHeard(list, k)) {
    const x = list[k];
    // also the bracket of (a_i b_j)^k
    const sign = stemOf(x)?.type === 'mo' ? stemOf(x).text : '';
    if (k > next && (!x || isRelation(x) || /^m(text|space)$/.test(x.type) || /^[,;:()[\]{}⟨⟩]$/.test(sign))) return true;
    if (startsAnew(x)) return true;
    // x_i 𝟙_A: "sub i 1"
    if (k === next && (!isLinked(list, i) || /^\d$/.test((stemOf(x)?.text || '').normalize('NFKC')))) return false;
    if (x.said || !/^m(sub|sup|subsup)$/.test(x.type) || isEmptyBase(x)) continue;
    const after = list[nextHeard(list, k)];
    const low = x.low || (x.type === 'msub' && x.script);
    if (low && (!isShort(low) || (needsItsEnd(list, k) && !isLinked(list, k) && !startsAnew(after)))) return false;
    // the end of a superscript is that of an index only where it stands in the same chain: ∂_μ φ^a x
    isChain &&= isIndexed(x) || isRaisedIndex(x);
    if (isChain && isRaisedIndex(x) && (!isShort(x.high || x.script) || isBeforeSum(x, after, list[nextHeard(list, nextHeard(list, k))]) || needsItsEnd(list, k))) return false;
  }
  return false;
}
const holdsChain = (script) => script?.type === 'mrow' && !script.fenced && !script.named && script.kids.some((k, i) => {
  const before = i && besideBlanks(script.kids, i, -1);
  return !!before && (isLetterOrNumber(before) || before.text === ')') && (isIndexed(k) || isRaisedIndex(k) || (startsAnew(k) && !(k.type === 'mi' && takesLimits(k))));
});
/**
 * e^{λ/t} and a_{i/b}: that the division is above, "e to the power lambda over
 * t end power" says with its last word alone. Not of numbers, of in/out and m/s.
 */
function isDivision(x) {
  if (!x || x.fenced || x.named || x.said) return false;
  const all = (x.type === 'mrow' ? x.kids : [x]).filter((k) => k.type !== 'mspace');
  const kids = /^[+−±∓-]$/.test(all[0]?.text || '') ? all.slice(1) : all;
  if (kids.length === 1 && kids[0].type === 'mrow') return isDivision(kids[0]);
  const letters = lettersIn(x);
  if (!letters.length || letters.every((k) => k.isUnit || k.upright) || letters.some((k) => k.type === 'mtext' || (!k.operator && [...k.text].length > 1))) return false;
  if (kids.length === 1) return kids[0].type === 'mfrac' && kids[0].bar && !kids[0].hasEnd && !fractions && isSimple(kids[0].top) && isSimple(kids[0].bottom);
  let depth = 0;
  let at = 0;
  for (const [k, y] of kids.entries()) {
    if (y.type !== 'mo') continue;
    if (/^[([{⟨]$/.test(y.text)) depth++;
    else if (/^[)\]}⟩]$/.test(y.text)) depth--;
    else if (!depth && y.text === '/' && !at && k && k < kids.length - 1) at = k;
    else if (!depth && !/^[·⋅×!∂∇]$/.test(y.text)) return false;
  }
  return at > 0;
}
const lettersIn = (x) => (x.type === 'mi' || x.type === 'mtext' ? [x] : [...(x.kids || []), ...['base', 'script', 'low', 'high', 'top', 'bottom'].map((key) => x[key]).filter(Boolean)].flatMap(lettersIn));
/** The 1 of x^{1/p}: nobody raises to the power 1. */
const isOneOver = (x) => { const first = x.kids?.find((k) => k.type !== 'mspace' && !/^[+−±∓-]$/.test(k.text || '')) || x; return (first.type === 'mfrac' ? first.top : first.type === 'mrow' ? edge(first) : first)?.text === '1'; };
const plainText = (x) => (x?.text || '').normalize('NFKC');
/** The BiCu₂ of BiCu₂PO₆, and the N₂ of N₂O also in italics: parts of a substance are no product. */
function isOfSubstance(list, i) {
  const [x, next] = [list[i], list[i + 1]];
  if (isElement(x) && stemOf(next)?.upright && /^[A-Z]/.test(stemOf(next).text || '')) return true;
  const name = (k) => (/^m(i|text)$/.test(stemOf(k)?.type) && /^(?:[A-Z][a-z]?)+$/.test(stemOf(k).text.trim()) ? stemOf(k).text.trim() : '');
  if (!name(x) || !name(next) || x.script?.type !== 'mn') return false;
  return (stemOf(x).type === 'mtext' || !!stemOf(x).upright) && (stemOf(next).type === 'mtext' || !!stemOf(next).upright) ? true : next.type === 'mi' && /^(?:H2O|N2O|D2O|H2S)$/.test(`${name(x)}${x.script.text}${name(next)}`);
}
/**
 * r^k s with an index above is "r superscript k end superscript s", or r^{ks}
 * would be heard, and a_i j "a sub i end sub j". A bracket belongs to what
 * stands before it, L^∞(Ω) and f_k(x), and the parts of a substance are no
 * product.
 */
function withEndOfScript(x, list, i) {
  if (!/^m(sub|sup|subsup)$/.test(x?.type) || x.said || isEmptyBase(x) || takesLimits(x.base)) return '';
  // β′_k x is told "beta prime sub k"
  if (x.type === 'msubsup' && isMark(x.high)) {
    const next = goesOnWith(x, list, i);
    if ((!isBeforeSlash(list, i) && (!next || next.opens || next.hangs)) || x.low.isLong || x.low.type === 'mo' || !isShort(x.low) || !words(x).endsWith(` sub ${words(x.low)}`) || (isHeardWithoutEnd(list, i) && !(isLinked(list, i) && hasOneThatNeedsIt()))) return '';
    return `${words(x)} end sub`;
  }
  const isBelow = x.type === 'msub';
  const key = x.type === 'msubsup' ? 'high' : 'script';
  const script = x[key];
  // u_+ v and u^± v, or u_{+v} would be heard
  if (isLoneSign(script)) {
    if (!isElement(x) && isBeforeSlash(list, i)) return withEndBehind(x, script, isBelow);
    if (isElement(x) || !needsEndOfSign(list, i)) return '';
    return withEndBehind(x, script, isBelow);
  }
  // r_∥/M is no r_{∥/M}, nor k_⊥ a one with the a below
  if (isBelow && script.type === 'mo' && !script.isLong && (isBeforeSlash(list, i) || (/^[∥⊥]$/.test(script.text) && goesOnWith(x, list, i)?.opens === false))) return withEndBehind(x, script, isBelow);
  if (script.isLong || script.type === 'mo' || (!isBelow && !script.upper)) return '';
  if (x.isInIndex && isShort(script) && words(x).endsWith(` sub ${words(script)}`)) return `${words(x)} end sub`;
  // ord_x A_0 and log_q #M: no product of letters with an index each
  const isOfOperator = isBelow && !!x.base.operator && !(script.type === 'mn' && /^(log|lg)$/.test(x.base.text));
  if (hasLongerTwin(x, list, i)) return words({ ...x, script: { ...script, isLong: true } });
  if (isOfOperator && isShort(script) && (isIndexed(list[nextHeard(list, i)]) || list[nextHeard(list, i)]?.text === '#')) return words({ ...x, script: { ...script, isLong: true } });
  const next = goesOnWith(x, list, i);
  if (!isBeforeSlash(list, i) && !leadsToEnd(list, i) && (!next || next.opens || (next.hangs && !isWordy(script)))) return '';
  if (endsWithShort(script, isBelow)) return words({ ...x, [key]: { ...script, isNested: true } });
  // F^{new}{}_{−+}: the word would be heard with the index below
  if (next?.hangs && !isBelow && isWordy(script)) return withEndBehind(x, script, isBelow);
  // log₂ n is no log_{2n} to anybody
  if (isBelow && script.type === 'mn' && /^(log|lg)$/.test(x.base.text || '')) return '';
  if (!isShort(script) || !words(x).endsWith(isBelow ? ` sub ${words(script)}` : ` superscript ${upperIndex(script)}`)) return '';
  if (!isBeforeSlash(list, i) && (script.text === '∞' || isOfSubstance(list, i) || (plainText(x.base) === 'k' && plainText(script) === 'B' && plainText(stemOf(list[nextHeard(list, i)])) === 'T'))) return '';
  return isBelow && isHeardWithoutEnd(list, i) && !(isLinked(list, i) && hasOneThatNeedsIt()) ? '' : words({ ...x, [key]: { ...script, isLong: true } });
}
function withEndBehind(x, script, isBelow) {
  const said = words(x);
  return said.endsWith(` sub ${words(script)}`) ? `${said} end sub` : !isBelow && said.endsWith(` superscript ${words(script)}`) ? `${said} end superscript` : '';
}
const isLoneSign = (x) => x?.type === 'mo' && /^[+−±∓]$/.test(x.text) && !x.isLong && !x.mark;
const hasSignAbove = (x) => /^m(sup|subsup)$/.test(x?.type) && !x.said && !isEmptyBase(x) && isLoneSign(x.high || x.script);
/** A sign asks for what it joins: "a sub plus a sub minus" and "a sub plus cosine x" sound like sums, and "K superscript plus K superscript minus" as well. */
function needsEndOfSign(list, i) {
  const at = nextHeard(list, i);
  // Σ⁺ + A is no Σ⁺⁺ A
  if (hasSignAbove(list[i]) && /^[+−±]$/.test(list[at]?.text || '')) return true;
  const next = goesOnWith(list[i], list, i);
  return next ? !next.opens && !next.hangs : isBeforeDot(list, i);
}
const isPlainRow = (x) => x?.type === 'mrow' && !x.said && !x.fenced && !x.named && x.kids.length > 0;
/** The row in rows of nothing else, as a cell holds it. */
const rowIn = (x) => (isPlainRow(x) && x.kids.length === 1 && isPlainRow(x.kids[0]) ? rowIn(x.kids[0]) : x);
function inRow(part, i, list) {
  const x = i && !limits && part?.type === 'mrow' && !part.fenced && !part.named && /^[→⟶]$/.test(edge(part)?.text || '') ? goesOnTo(part, list[i - 1]) : part;
  // √2 :cos φ:, where the root ends before what stands in normal order
  if (/^m(sqrt|root)$/.test(x?.type) && list[i + 1]?.text === ':' && list.slice(i + 3).some((k) => k.text === ':')) return words({ ...x, hasEnd: true });
  // A ∖ ⋃ B: the large sign with nothing below it joins nothing to what stands before it
  if (x?.type === 'mo' && x.large && !x.said && /^[⋃⋂]$/.test(x.text) && list[i + 1] && (list[i + 1].type !== 'mo' || /^[([{]$/.test(list[i + 1].text)) && list[i + 1].type !== 'mspace' && (!i || (list[i - 1].type === 'mo' && !/^[)\]}⟩|∣]$/.test(list[i - 1].text)))) return `the ${words(x)} of`;
  // (∫_0^a + ∫_b^∞) f: nothing stands behind the first of them
  if (/^m(under|over|underover|sub|sup|subsup)$/.test(x?.type) && !x.accent && !x.said && /^[∫∬∭∮]$/.test(x.base?.text || '')) {
    const next = besideBlanks(list, i, 1);
    if (next?.type === 'mo' && /^[+)\]}=]$/.test(next.text)) return words(x).replace(/ of$/, '');
  }
  const goesOnHere = () => goesOn(list, i + 1) || isNamed(list[nextHeard(list, i)]) || (x.type === 'mfrac' && /^[□◻]$/.test(list[i + 1]?.text || ''));
  const mayGoOn = /^m(frac|sqrt|root)$/.test(x?.type) || (x?.type === 'menclose' && x.notation !== 'box' && !x.to) || (hasDots && isDotted(x) && list[i + 1]?.text !== '/');
  // log(a/b) is not (log a)/b
  const name = /^m(sub|sup|subsup)$/.test(list[i - 1]?.type) ? list[i - 1].base : list[i - 1];
  const isOfFunction = x?.type === 'mfrac' && name?.type === 'mi' && /^(log|ln|lg|exp|a?(rc)?(sin|cos|tan)h?|min|max|det)$/.test(name.text) && isSimple(x.top) && isSimple(x.bottom);
  if (isOfFunction || isAdded(list, i) || isBehindNumber(list, i) || isBehindFactor(list, i) || (mayGoOn && goesOnHere())) return words({ ...x, hasEnd: true });
  // ᵗh is the transpose of h, whatever stands before it; ʷΠ has its index on the left
  // _𝒱 Cat: behind a ∈ or a ×_𝒮 the index would be heard as that of the sign
  if (x?.type === 'msub' && isEmptyBase(x) && !x.said && x.script && !(x.script.type === 'mn' && isElement(list[i + 1])) && stemOf(list[i + 1])?.type === 'mi' && !stemOf(list[i + 1]).operator && !x.hangs && /^\p{L}/u.test(stemOf(list[i + 1]).text)) return `left sub ${words(x.script)}${isShort(x.script) && !isNameOfMany(x.script) ? '' : ' end sub'}`;
  if (x?.type === 'msup' && isEmptyBase(x) && !x.said && !isMark(x.script) && isOwner(list[i + 1])) {
    if (!x.isPlaced && /^[tT]$/.test(x.script.text?.normalize('NFKC') || '')) return isTransposedFactor(list, i + 1) ? '' : 'the transpose of';
    if (x.script.type !== 'mn' && (x.isPlaced || !i || list[i - 1].type === 'mo' || /^m(sup|subsup)$/.test(list[i - 1].type))) return `left superscript ${words(x.script)}${isShort(x.script) && !isNameOfMany(x.script) ? '' : ' end superscript'}`;
  }
  // ᵗh v is no ᵗ(hv)
  const left = list[i - 1];
  if (left?.type === 'msup' && isEmptyBase(left) && !left.said && !left.isPlaced && /^[tT]$/.test(left.script.text?.normalize('NFKC') || '') && isTransposedFactor(list, i)) return `${words(x)} transpose`;
  // c_max n is no c_{max n}, nor w^{(m)}(n) a w^{(m)(n)}
  const next = list[i + 1];
  if (x?.type === 'msub' && !isEmptyBase(x) && (isWord(x.script) || (x.script.type === 'mi' && /^\p{L}{2,}$/u.test(x.script.text))) && !takesLimits(x.base) && isLetterOrNumber(next)) return words({ ...x, script: { ...x.script, isLong: true } });
  // β^{upper} X is no β^{upper X}, nor S^{long}(α) an S^{long(α)}
  const raised = /^m(sup|subsup)$/.test(x?.type) && !x.said && !isEmptyBase(x) && !takesLimits(x.base) ? x.script || x.high : null;
  if (raised?.upper && !raised.isLong && isWordy(raised) && /\p{L}{2}/u.test(words(raised)) && (isLetterOrNumber(next) || (next?.type === 'mo' && next.text === '(') || next?.fenced)) return words({ ...x, [x.script ? 'script' : 'high']: { ...raised, isLong: true } });
  if (x?.type === 'msup' && isInBrackets(x.script) && x.script.upper && next?.type === 'mo' && next.text === '(') return words({ ...x, script: { ...x.script, isLong: true } });
  // all below is about scripts, rows, fractions, arrows, slashes and braces
  if (x && isLeaf(x.type) && !/[→⟶/{]/.test(x.text || '')) return words(x);
  // ⁶₃Li and ₃Li⁶: what stands before the sign of an element is no index of what stands before that
  const isFigure = (y) => y.type === 'mn' || (y.type === 'mtext' && /^\d+$/.test(y.text.trim()));
  if (/^msub(sup)?$/.test(x?.type) && isEmptyBase(x) && !x.said && [x.low || x.script, x.high || x.script].every(isFigure) && (isElement(list[i + 1]) || isParticle(list[i + 1]))) return `${x.high ? `presuperscript ${words(x.high)} ` : ''}presubscript ${words(x.low || x.script)}`;
  // ᵃ_bM, and the scripts \sideset puts before a sum
  if (x?.type === 'msubsup' && isEmptyBase(x) && !x.said && (isOwner(list[i + 1]) || stemOf(list[i + 1])?.large)) return `presuperscript ${words(x.high)}${isShort(x.high) ? '' : ' end superscript'} presubscript ${words(x.low)}${isShort(x.low) ? '' : ' end sub'}`;
  // x \,{}_2F_1: the 2 is no index of x
  if (i && x?.type === 'msub' && isEmptyBase(x) && list[i - 1].type !== 'mo') return `, ${words(x)}`;
  // 2^s s is no 2^{ss}, and 2^{−i}(r−1) no 2^{−i(r−1)}
  if (/^m(sup|subsup)$/.test(x?.type) && x.base?.type === 'mn' && !x.said && holdsLetter(x.script || x.high) && ((list[i + 1]?.type === 'mi' && !list[i + 1].operator) || (list[i + 1]?.text || list[i + 1]?.kids?.[0]?.text) === '(')) return words({ ...x, hasEnd: 'sum' });
  // b^{−z} t is no b^{−zt}, and N^{−2} log N no N^{−2 log N}
  if (/^m(sup|subsup)$/.test(x?.type) && !x.said && endsUnheard(x.script || x.high, list[i + 1])) return words({ ...x, hasEnd: 'sum' });
  // n^{−1} 2^j and M² 𝟙_A: "1 2" would be a number, also where the face of the 1 is said behind it
  if (/^m(sup|subsup)$/.test(x?.type) && !x.said && /^\d/.test((/^m[in]$/.test(stemOf(list[i + 1])?.type) ? stemOf(list[i + 1]).text : '').normalize('NFKC')) && edge(x.script || x.high, true)?.type === 'mn' && !/ (squared|cubed)$/.test(words(x))) return words({ ...x, hasEnd: 'sum' });
  // 2^{11} − 1 is no 2^{11−1}
  if (x?.type === 'msup' && !x.said && !list[i + 1]?.said && x.base?.type === 'mn' && x.script.type === 'mn' && !/^[23]$/.test(x.script.text) && /^[+−±∓-]$/.test(list[i + 1]?.text || '')) return words({ ...x, hasEnd: 'sum' });
  // x^{−r} − 1 is no x^{−r−1}
  if (isBeforeSum(x, list[i + 1], list[i + 2]) || endsWithProduct(list, i)) return words({ ...x, hasEnd: 'sum' });
  // log^K m, where K is a name
  if (x?.type === 'msup' && x.base?.operator && !x.said && x.script.upper && x.script.type === 'mi' && (isLetterOrNumber(next) || next?.type === 'mi' || (next?.text === '(' && /^(log|ln|lg|exp|a?(rc)?(sin|cos|tan)h?)$/.test(x.base.text)))) return words({ ...x, script: { ...x.script, isLong: true } });
  // log⁴ n is no log^{4n}
  if (x?.type === 'msup' && x.base?.operator && !x.said && !/^(minus 1|[23])$/.test(words(x.script)) && !x.script.upper && (isLetterOrNumber(next) || next?.text === '(')) return words({ ...x, hasEnd: 'sum' });
  // ⟨x, y⟩_- + ι: "sub minus plus" would be one sign
  if (x?.type === 'msub' && !x.said && !isEmptyBase(x) && isLoneSign(x.script) && /^[+−±∓]$/.test(list[i + 1]?.text || '') && !list[i + 1].said) {
    const s = words(x);
    return / sub (plus|minus|plus or minus|minus or plus)$/.test(s) ? `${s} end sub` : s;
  }
  // Σ⁺ + A is no Σ⁺⁺ A
  if (/^m(sup|subsup)$/.test(x?.type) && /^[+−±]$/.test((x.script || x.high)?.text || '') && (/^[+−±]$/.test(list[i + 1]?.text || '') || stemOf(list[i + 1])?.type === 'mn') && !x.said && !isEmptyBase(x)) {
    const s = words(x);
    return /[\p{L}\d)] superscript (plus|minus|plus or minus)$/u.test(s) ? `${s} end superscript` : s;
  }
  // λ → 3/2 λ: "to the fraction" is said of powers; in ε → 0 below a limit, and of a map f : ℝ → 0, nobody hears one, nor in A → B → 0
  // nor T → T₀ and y → y + δ a map or a decay
  if (/^[→⟶]$/.test(x?.text || '') && i && !limits && !x.said && leadsOn(list, i)) return 'right arrow';
  if (/^[→⟶]$/.test(x?.text || '') && i && !limits && !x.said && tends(list, i)) return 'goes to';
  if (/^[→⟶]$/.test(x?.text || '') && i && !limits && !x.said) {
    const word = beforeLimit(list, i);
    // one word for the arrows of A → ⨁ A_i → B
    if (word || leadsToSum(list)) return word || 'right arrow';
  }
  // λ → (3/2) λ, where "to the fraction" would be a power
  if (/^[→⟶]$/.test(x?.text || '') && i && !limits && !x.said && /^m(?:frac|sqrt|root)$/.test(list[nextHeard(list, i)]?.type || '') && (isFactor(list, nextHeard(list, i) + 1) || words(list[nextHeard(list, i)]).startsWith('the '))) return 'right arrow';
  // ∀x (p(x) → q(x)): what an arrow is among signs of logic, "to" is not
  if (/^[→⟶]$/.test(x?.text || '') && i && !limits && !x.said && isOfLogic(list)) return 'right arrow';
  // G^−/2 is no G^{−/2}, nor H′_k/F one with the F below
  const endsBeforeSlash = list[i + 1]?.text === '/' && /^m(sup|subsup)$/.test(x?.type) && !x.said && !claimsPower(x) && withEndOfScript(x, list, i);
  if (endsBeforeSlash) return endsBeforeSlash;
  // "K to the minus 1 over 2" is also said of a root
  if (list[i + 1]?.text === '/' && (x?.type === 'msup' || x?.type === 'msubsup') && !x.said) return words({ ...x, hasEnd: isBeforeSlash(list, i) && words(x.script || x.high) !== 'minus 1' ? 'sum' : true });
  if (x?.text === '/' && !x.said && (saysSlash(list) || !besideBlanks(list, i, 1))) return 'slash';
  // ×_i X_i at the start of a row or behind an =: it joins nothing before it
  if (x?.type === 'munder' && !x.accent && x.base?.type === 'mo' && isJoining(x.base) && list[i + 1] && (!i || takesLimits(SCRIPTS.test(list[i - 1].type) || /^m(under|over|underover)$/.test(list[i - 1].type) ? list[i - 1].base : list[i - 1]) || (list[i - 1].type === 'mo' && !/^[)\]}⟩!]$/.test(list[i - 1].text)))) return over(x);
  // X ∐_W Y joins two things over W, and is no product of an X with all Y
  if (/^m(under|sub)$/.test(x?.type) && !x.accent && /^[∏∐]$/.test(x.base?.text || '') && isJoinedOver(x, list, i)) return `${words(x.base)} with ${words(x.script)} below,`;
  // the last of a cell, or of braces: (−1)^s & ∑
  const own = isPlainRow(x) && list[i + 1] ? rowIn(x) : null;
  if (own) {
    const at = own.kids.findLastIndex((k) => k.type !== 'mspace' || wordsOrNone(k));
    if (/^m(sub|sup|subsup)$/.test(own.kids[at]?.type)) {
      const whole = [...own.kids, ...list.slice(i + 1, i + WIDEST).flatMap((k) => (isPlainRow(k) ? rowIn(k).kids.slice(0, WIDEST) : k.type === 'mrow' && !k.kids.length ? [] : [k]))];
      const said = withEndOfPower(own.kids[at], whole, at) || withEndOfScript(own.kids[at], whole, at);
      if (said) return words({ ...own, kids: own.kids.map((k, n) => (n === at ? { ...k, said } : k)) });
    }
  }
  // (K, ≤, 0, 1, {}^∘): an operation, and no degrees of anything
  if (x?.type === 'msup' && isEmptyBase(x) && !x.said && x.script.text === '∘') { const before = besideBlanks(list, i, -1); if (before && !isAngle(before) && !(before.type === 'mo' && /^[)\]}|∣]$/.test(before.text))) return 'superscript circle'; }
  const ended = withEndOfPower(x, list, i) || withEndOfScript(x, list, i);
  if (ended) return ended;
  // the brace and its lines are one group in 2 \begin{cases}
  if (x?.type === 'mrow' && !x.said && x.kids[0]?.text === '{' && casesAt(x.kids, 1)) {
    const last = list.slice(0, i).findLast((k) => k.type !== 'mspace');
    if (last?.type === 'mn' || isLetterOrNumber(last)) return `times ${words(x)}`;
    if (isOfSets(list, i)) return words(x).replace(/^a value in /, '');
  }
  if (x?.text === '{' && x.type === 'mo' && casesAt(list, i + 1)) {
    const last = list.slice(0, i).findLast((k) => k.type !== 'mspace');
    if (!last || isRelation(last) || last.role === 'rel') return '';
    // 2 { … is a product; behind a minus the brace is no more told than behind an =
    return last.type === 'mn' || isLetterOrNumber(last) ? 'times' : '';
  }
  // "v in 2 cases": what it is in is a set, and no value
  if (x?.type === 'mtable' && casesAt(list, i)) { const words = casesWords(casesAt(list, i)); return isOfSets(list, i) ? words.replace(/^a value in /, '') : words; }
  // nothing closes the brace on the page, and what stands behind it, A = …, is none of its lines
  if (x?.type === 'mtable' && x.lines && x.rows.length > 1 && isBehindBrace(list, i) && x.rows.every((r) => r.some((c) => holdsRelation(c) || isRelation(edge(c))))) return `${words(x).replace(/(?:\s*[.,;]| (?:comma|period|semicolon))+\s*$/, '')}; end brace`;
  if (x?.type === 'mtable' && isSystem(list, i)) return joinLines(x.rows, x.rows.map((r) => (statesInRows(x.rows) ? lineWords(r) : r.map(wordsOrNone).filter(Boolean).join(', ').replace(/ comma,/g, ',')))).replace(/(?:\s*[.,;]| (?:comma|period|semicolon))*(\s*,? equation \([^()]*\))?\s*$/, (_, number) => `; end brace${number || ''}`);
  if (x?.type === 'mtable' && list[i - 1]?.fence && list[i + 1]?.fence) return tableWords(x, true, isMatrixIn(x, list[i - 1], list[i + 1]));
  // R_{\text{max}} \text{speed}: only what ends with its script lets the next word run into that
  const last = /^m(sub|sup|subsup)$/.test(x?.type) && !x.said && (x.high || x.script);
  if (last?.type === 'mtext' && isWord(last) && /^\s*\p{L}{2}/u.test(list[i + 1]?.text || '') && !list[i + 1].operator) return `${words(x)},`;
  // x maps-to arrow with E above, r: without the pause the label would be "E above r"
  if (/^m(under|over|underover)$/.test(x?.type) && !x.accent && !x.said && list[i + 1] && !/^(mspace|mtext)$/.test(list[i + 1].type) && !(list[i + 1].type === 'mo' && /^[)\]}⟩|∣‖∥,;:.!]$/.test(list[i + 1].text))) { const said = words(x); return / (?:above|below)$/.test(said) ? `${said},` : said; }
  return words(x);
}
/** Whether a wide blank behind the thing at `i` ends what a slash divides by: r/2πR² ẑ is no r/(2πR²ẑ). */
function endsDenominator(list, i) {
  if (!list[i]?.blankBehind || !isFactor(list, i + 1) || list[i + 1].text === '/') return false;
  let from = i;
  while (from >= 0 && list[from].type !== 'mo' && list[from].type !== 'mtext' && list[from].type !== 'mspace' && (from === i || !list[from].blankBehind)) from--;
  return list[from]?.text === '/' && !list[from].said;
}
const all = (list) => (slashes.delete(list), list).map((x, i) => { const said = inRow(x, i, list); return said && endsDenominator(list, i) ? `${said},` : said; }).filter(Boolean).join(' ')
  .replace(/\barg the (max|min|sup|inf)\b/g, 'the arg $1')
  // \perp\!\!\!\perp
  .replace(/\bdegrees capital ([CF])(?=$| (?:to|minus|plus or minus)\b)/g, (_, c) => `degrees ${c === 'C' ? 'Celsius' : 'Fahrenheit'}`)
  .replace(/\bright and left harpoons\b/g, (said) => (holdsSubstance(list) ? 'in equilibrium with' : said));

/** One word typed in \text, which ends as one in \mathrm does; and a word alone in its row. */
const isWord = (x) => (x?.type === 'mtext' && /^[\p{L}\p{N}_]+(?:[-‐][\p{L}\p{N}_]+)*$/u.test(x.text.trim())) || (x?.type === 'mrow' && x.kids.length === 1 && isWord(x.kids[0]));
/** r_> = max(r, r′): "r sub greater than equals" is r ≥. */
const isCompared = (x) => (x?.type === 'mrow' ? x.kids.length === 1 && isCompared(x.kids[0]) : x?.type === 'mo' && /^[<>=≤≥⩽⩾]$/.test(x.text));
/** Whether a script needs no words for its end: one sign, or a number with a sign before it. */
/** RL before a D: the letters behind a name on the left would be heard as more of it. */
const isNameOfMany = (x) => x.type === 'mi' && /^\p{L}{2,}$/u.test(x.text || '');
const isShort = (x) => !x.isLong && ((isSimple(x) && !isCompared(x)) || isWord(x) || (x.type === 'mrow' && x.kids.length === 2 && ((/^[−+±]$/.test(x.kids[0].text || '') && x.kids[1].type === 'mn') || (x.kids[0].text === '−' && x.kids[1].type === 'mi'))));
/** An index of a sign and what it goes with, T²_{−k}: with no end "sub minus k squared" would have the square of −k below. */
const isSigned = (x) => x?.type === 'mrow' && !x.named && x.kids.length === 2 && /^[−+±∓]$/.test(x.kids[0].text || '');
/** One pair of brackets around all of it, whose end is heard: (k), but not (1)(m+n) or (1)j. */
const isInBrackets = (x) => x?.type === 'mrow' && /^[([]$/.test(x.kids[0]?.text || '') && /^[)\]]$/.test(x.kids.at(-1).text || '') && x.kids.filter((k) => /^[([]$/.test(k.text || '')).length === 1;
const startsWith = (x, c) => x?.type === 'mrow' && x.kids[0]?.text === c;
/** Whether nothing else tells where an index above is over: brackets do. */
const isOpen = (x) => !!x.isLong || (!isShort(x) && !isInBrackets(x));

/** The words of what stands above as an index; those of a tensor are digits, no number. */
let raised = 0;
const upperIndex = (x) => { raised++; try { return x.upper === 'digits' ? [...x.text].join(' ') : words(x); } finally { raised--; } };

/** The 4th, the j-th, the (i+1)-th (`ordinal`, meaning.js); the st of a letter may be short for anything. The digits may stand before the formula. 2^{nd} in italics is one only by itself (`alone`). */
function isOrdinal(base, script, alone = false) {
  if (script?.isNoOrdinal) return false;
  const s = words(script);
  if (base?.type === 'mn' || !words(base)) return /^(st|nd|rd|th|t h)$/.test(s) || (alone && /^(s t|n d|r d)$/.test(s));
  if (script?.ordinal) return true;
  return (s === 'th' || (s === 't h' && base?.text !== 'e')) && /^[a-z]$/i.test((base?.text || '').normalize('NFKC'));
}
/** Whether a ket or a bra holds more than one thing: |a, b⟩. */
const holdsMore = (x) => x.kids.length > 3 || (x.kids[1]?.type === 'mrow' && !x.kids[1].fenced && x.kids[1].kids.length > 1);
/** What has a script says where it ends: the square of all of x/y, not of y. */
/** \left/ B \right. behind A: all of B is what A is divided by, a relation as well. */
const isDividedOut = (x) => x?.type === 'mrow' && !!x.fenced && x.kids.length === 2 && x.kids[0].text === '/' && x.kids[1].type === 'mrow' && x.kids[1].kids.some((k) => k.type === 'mo' && !/^[()[\]{}]$/.test(k.text));
/** n over k in the parentheses of a binomial. */
const isBinomial = (x) => x?.type === 'mrow' && !!x.fenced && x.kids.length === 3 && x.kids[1].type === 'mfrac' && !x.kids[1].bar && /^\(\(?$/.test(x.kids[0].text || '');
/** The words of ((n k)), how often one takes k of n things where each may be taken again; `chooses`: what the paper has for it. */
const binomialWords = (x) => (x.kids[0].text === '(' ? ['quantity', 'choose', 'end quantity'] : x.chooses ? ['quantity', x.chooses, 'end quantity'] : ['double paren', 'over', 'close double paren']);
const isClosedBinomial = (x) => x.isRaised || isLongBinomial(x) || (x.kids[0].text !== '(' && !x.chooses);
/** Closes the binomials of a formula that stand side by side or are part of a sum in another one: in "N choose k minus a choose b" nobody hears where one is over. */
function closeBinomials(x) {
  const parts = partsOf(x);
  const list = (x.kids || []).filter((k) => k.type !== 'mspace');
  // of ρ (x α) and (r j) j^m, a list with a sign between its things or a function before them, one would not hear what is in the binomial
  const isOf = (y) => !!y && (y.type === 'mo' ? /^[⊗⊙⊠⊕·⋅∘×*∗⋆/]$/.test(y.text) : y.type !== 'mtext');
  const comesBefore = (y) => (isOf(y) && !takesLimits(y) && !takesLimits(y.base)) || /^[)\]}!]$/.test(y?.text || '');
  const comesAfter = (y) => isOf(y) || /^[(\[{!]$/.test(y?.text || '');
  // (n choose 2) − e is no (n choose 2 − e), nor 1 + (n choose 2) one of 1 + n
  const isInSum = (k, i) => [list[i - 1], list[i + 1]].some((y) => y?.type === 'mo' && /^[+−±∓-]$/.test(y.text));
  list.forEach((k, i) => { if (isBinomial(k) && (comesBefore(list[i - 1]) || comesAfter(list[i + 1]) || isInSum(k, i))) k.isRaised = true; });
  if (isBinomial(x)) for (const part of [x.kids[1].top, x.kids[1].bottom]) if (!isBinomial(part)) for (const k of part?.kids || []) if (isBinomial(k)) k.isRaised = true;
  parts.forEach(closeBinomials);
}
/** 2k, of which "2 k choose k" may take the k alone. */
const isProduct = (y) => y?.type === 'mrow' && (y.kids.length === 1 ? isProduct(y.kids[0]) : y.kids.filter((k) => k.type !== 'mo' && k.type !== 'mspace').length > 1);
/** One with more than a letter or a number in it: "n minus m choose k" may begin at the m. */
const isLongBinomial = ({ kids: [, { top, bottom }] }) => [top, bottom].some((y) => !isSumIn(y) && (isBinomial(y) || y?.kids?.some((k) => isBinomial(k) || (k.type === 'mo' && /^[+−±∓-]$/.test(k.text))) || isProduct(y)));
/** A binomial inside another says where it ends. */
const delimited = (x) => (isBinomial(x) ? { ...x, isRaised: true } : x);
/** Whether one of the two of a binomial is a sum: "n minus 1 choose k" may choose from the 1 alone. */
const isSumIn = (y) => y?.type === 'mrow' && !y.fenced && (y.kids.length === 1 ? isSumIn(y.kids[0]) : y.kids.some((k, i) => i > 0 && k.type === 'mo' && /^[+−±∓-]$/.test(k.text)));
const chosen = (y) => (isSumIn(y) ? `quantity ${words(delimited(y))} end quantity` : words(delimited(y)));
/** A base as it is said before a script: "n choose k to the 5" would raise the k alone. */
const endOf = (x) => (isBinomial(x) ? { ...x, isRaised: true } : x?.type === 'mrow' && !x.named && x.kids.length === 1 && (!x.fenced || x.kids[0].named) ? endOf(x.kids[0]) : x?.named || /^m(frac|sqrt|root)$/.test(x?.type) ? { ...x, hasEnd: true } : x);
/** Stars, daggers and primes, one or more. */
const isMark = (x) => /^[∗*⋆★†‡′]$/.test(x?.text || '') || (x?.type === 'mrow' && x.kids.length > 1 && x.kids.every((k) => k.type === 'mo' && isMark(k)));
/** What has degrees with a ring above it: 30, θ and θ₁. So has R45, a turn to the right. A set S, S₁ or (A × B) has an interior, a function f a dual, and a measure ν is no angle. */
const isAngle = (x) => (/^m(sub|over)$/.test(x?.type) ? isAngle(x.base) : x?.type === 'mn' || /^\p{L}{1,2}\d+$/u.test(x?.text || '') || (x?.type === 'mrow' && !x.fenced && x.kids.at(-1)?.type === 'mn' && x.kids.slice(0, -1).every((k) => k.type === 'mi' && k.upright)) || x?.type === 'mtext' || (x?.type === 'mi' && /^[αβγδθλφϕψωϑ]$/u.test(x.text.normalize('NFKC'))));
function power(base, script, hasEnd = false) {
  // V$^\textnormal{-}$
  if (script.type === 'mtext' && /^\s*[-+−–]\s*$/.test(script.text)) script = { type: 'mo', text: script.text.trim() === '+' ? '+' : '−' };
  const b = arrowOr(base);
  // the 4th, the j-th
  if (b && isOrdinal(base, script)) return `${b}${/\d$/.test(b) ? '' : / paren$/.test(b) ? ' ' : '-'}${words(script).replace(' ', '')}`;
  if (script.isOfTime) return `${b} ${script.mark}`;
  if (script.upper && (script.isNested || holdsEnds(script, upperIndex(script), 'end superscript') || isStated(base, script) || isDivision(script))) return `${b} superscript quantity ${upperIndex(script)} end quantity`;
  if (script.upper) return `${b}${b ? ' ' : ''}superscript ${upperIndex(script)}${isOpen(script) || (hasEnd === 'sum' && script.type !== 'mo' && !isInBrackets(script)) ? ' end superscript' : ''}`;
  if (/^[∘°]$/.test(script.text || '')) return `${b} ${script.text === '∘' && b && (script.isInterior || !isAngle(base)) ? 'superscript circle' : 'degrees'}`;
  // z star sub i: "z sub i star" is also what z has with an i star below it; a longer index says where it ends, and no sign alone has a star
  if (base?.type === 'msub' && isMark(script) && isShort(base.script) && base.script.type !== 'mo') return index({ ...base.base, said: power(base.base, script) }, base.script);
  const s = below(script).replace(/^is (?=(less|greater) than)/, '').replace(/^prime( prime){1,2}$/, (m) => (m.length > 11 ? 'triple prime' : 'double prime'));
  // ^{gX}, but ^gX is "superscript g capital X"; the marks of authors, 1,2 or 2∗, need no end
  const isMarks = script.type === 'mrow' && script.kids.some((k) => /^[,∗*⋆†‡§¶]$/.test(k.text));
  if (!b) return /prime$/.test(s) || /^star( star)+$/.test(s) ? s : `superscript ${s}${isShort(script) || isMarks || script.type !== 'mrow' ? '' : ' end superscript'}`;
  // an arrow has no powers, and "to to the" is no sentence
  if (/^[\u2190-\u21ff\u27f5-\u27ff]$/.test(base.text || '') && !/^(star|plus|prime)$/.test(s)) return `${b} superscript ${s}${isShort(script) ? '' : ' end superscript'}`;
  if (script.mark) return `${b} ${script.mark}`;
  // the marks of significance, also with commas between them
  const signs = script.type === 'mrow' ? script.kids : [script];
  if (signs.some((k) => k.text !== ',') && signs.every((k) => /^[∗*⋆†‡§¶,]$/.test(k.text || ''))) return `${b} ${signs.filter((k) => k.text !== ',').map(words).join(' ')}`;
  if (isBinomial(script)) return `${b} to the power ${s} end power`;
  if (s === '2') return `${b} squared`;
  if (s === '3') return `${b} cubed`;
  if (/^(top|intercal)$/.test(s)) return `${b} transpose`;
  if (script.text === '∨') return `${b} superscript vee`;
  // a forward step Δ⁺, a phase I⁻, the units ℤ^×
  if (script.type === 'mo' && /^[+−±×]$/.test(script.text)) return `${b} superscript ${s}`;
  if (signsOnly(script, '!')) return `${b} upper shriek`;
  if (/^[<>≤≥⩽⩾]$/.test(script.text || '')) return `${b} superscript ${s} end superscript`;
  if (/^(((double|triple) )?prime|star|dagger|top|perp|perpendicular)$/.test(s) || (/\d$/.test(b) && /^star( star)+$/.test(s))) return `${b} ${s}`;
  if (isDivision(script) && !isOneOver(script)) return `${b} to the power quantity ${s} end quantity`;
  return isShort(script) && !(hasEnd && (script.type === 'mrow' || hasEnd === 'sum')) ? `${b} to the ${s}` : `${b} to the power ${s} end power`;
}
/** Whether the words of x say that something is raised to a power. */
function claimsPower(x) {
  if (!x.said && x.type === 'msubsup' && isEmptyBase(x)) return x.low.type === 'mn' && x.high.type === 'mn';
  if (x.said || !words(x.base) || (takesLimits(x.base) && !isMark(x.script || x.high))) return false;
  const high = x.type === 'msup' ? x.script : x.high;
  return / (squared|cubed|to the( power)? .*)$/.test(power({ type: 'mi', text: x.base?.type === 'mn' ? '7' : 'x' }, high, x.hasEnd));
}
/** What stands above or below a sign: (2.3) there is the number of a formula. */
const remark = (x) => (x?.type === 'mo' && !x.said && /^[∧∨]$/.test(x.text) ? (x.text === '∧' ? 'wedge' : 'vee') : x?.type === 'mrow' && x.kids.length === 3 && x.kids[1].type === 'mn' && signsOnly(x.kids[0], '(') && signsOnly(x.kids[2], ')') ? `(${x.kids[1].text})` : words(x));
const signsOnly = (x, c) => x.type === 'mo' && x.text === c;
/** What takes limits: in the text of a line they stand beside it as scripts. */
/** sup_1, the first of several maps: nothing is taken over a number. */
const isNumberedMap = (x) => /^(?:sup|inf|max|min)$/.test(x.base?.text || '') && x.script?.type === 'mn';
const takesLimits = (x) => (/^m(over|under)$/.test(x?.type) && x.accent ? x.base?.text === 'lim' : x?.type === 'mo' ? /^([∑∏∐⨿∫∬∭⨌∮∯∰⨋⨍⨏∱∲∳⋃⋂⨄⨆⨅⨁⨂⨀⋀⋁]|∫⋯∫|[=∼][∫∬∭])$/.test(x.text) : x?.type === 'mi' && !x.isQuantity && /^(lim|(lim|arg|ess) ?(sup|inf|max|min)|sup|inf|max|min|colim)$/.test(withoutAccents(x.text).replace(/\s/g, ' ')));
const ARROWS = { '→': 'right arrow', '⟶': 'right arrow', '←': 'left arrow', '⟵': 'left arrow', '↔': 'left right arrow', '⟷': 'left right arrow' };
const areArrows = (x) => x?.type === 'mrow' && x.kids.length === 2 && x.kids.every((k) => ARROWS[k.text]);
const isRelation = (x) => areArrows(x) || x?.type === 'mo' && /^[=<>≤≥⩽⩾∼≈≡≅≃≐→⟶←⟵⇒⟹⇐⟸↔⟷⇔⟺⇌⇋⇀⇁↼↽⊢⊨⊩⊫⊪↦⟼↪↠∈⊂⊆≺≻⪯⪰≷≶⋛⋚≪≫≲≳⫝]\u0338?$/.test(x.text);
const NAMED = { '→': 'arrow', '⟶': 'arrow', '⇒': 'double arrow', '⟹': 'double arrow', '⇐': 'double left arrow', '⟸': 'double left arrow', '⇌': 'equilibrium arrow', '↪': 'hooked arrow', '↠': 'two-headed arrow', '↞': 'two-headed left arrow', '↦': 'maps-to arrow', '⟼': 'maps-to arrow' };
const named = (x) => (areArrows(x) ? x.kids.map((k) => ARROWS[k.text]).join(' and ') : NAMED[x.text] || (x.text?.endsWith('\u0338') && NAMED[x.text.slice(0, -1)] ? `not ${NAMED[x.text.slice(0, -1)]}` : '') || (/^=+$/.test(x.type === 'mrow' ? x.kids.map((k) => k.text).join('') : x.text) ? 'equals' : words(x)));
/** What no sign that takes limits is in: something below it is a remark, as below the bracket of \underbracket. */
/** The × of X × Y, also with an arrow above. */
const isJoining = (x) => (x?.type === 'mover' && x.accent ? isJoining(x.base) : x?.type === 'mo' && /^[×+⊗⊕∗*⋆⨿⊔⊠∘·⊞]$/.test(x.text));
const isSum = (x) => x?.type === 'mrow' && x.kids.length > 1 && x.kids.some((k) => /^m(?:i|n|frac|sqrt|root|row|sub|sup|subsup)$/.test(k.type)) && !x.kids.some((k) => k.operator || k.large || takesLimits(k) || takesLimits(k.base));
/** Two numbers with a point above and below a number, or by themselves behind one of the text. */
const areErrors = (x) => x.type === 'msubsup' && [x.high, x.low].every((y) => y.type === 'mn' && /^\d*\.\d+$/.test(y.text)) && (!words(x.base) || x.base.type === 'mn');
/** A brace, bracket or parenthesis over or under a part, which holds it together. */
const isBrace = (x) => /^[⏞⏟⎴⎵⏜⏝]$/.test(x?.script?.text || '');
const part = (x) => `the part ${words(x.base)} end part`;
/** The max of T_max, which seems to go on where a letter does not. */
const isWordy = (x) => isWord(x) || (x.type === 'mi' && [...x.text].length > 1);
/** p_{p_m n} and 1_{t ≤ T_max}: the end of an index in an index is said where a letter follows, or the one end heard behind n would be its. */
const withInnerEnds = (x) => (x.type === 'mrow' ? { ...x, kids: x.kids.map((k, i) => (k.type === 'msub' && !k.isLong && isShort(k.script) && (/^m[in]$/.test(x.kids[i + 1]?.type) || isWordy(k.script)) ? { ...k, script: { ...k.script, isLong: true } } : k)) } : x.type === 'msub' && !x.isLong && isWordy(x.script) ? { ...x, script: { ...x.script, isLong: true } } : x);
/** S_{W_β W_{ββ}} and G^{P_i^a P_o^b}: an end that is said before the outer one is over would be heard as that of the outer one. */
const holdsEnds = (script, said, end) => script?.type === 'mrow' && !script.fenced && !script.named && !isInBrackets(script) && !(script.kids[0]?.text === '{' && script.kids.at(-1).text === '}') && new RegExp(`\\b${end}\\b(?! end)(?=.)`).test(said);
/** Û_{t=t_s}(ψ): "sub t equals t sub s" would be heard as an equation, so the index says where it begins, too. Not of (t = 1), which brackets hold, nor behind a bar. */
const isStated = (base, script) => {
  const under = (x) => (x?.type === 'mover' && x.accent ? under(x.base) : x);
  const core = under(stemOf(under(base)));
  if (script?.type !== 'mrow' || script.fenced || script.named || isInBrackets(script) || (!/^[1𝟙𝟏]$/u.test(core?.text || '') && (core?.type !== 'mi' || !/^\p{L}/u.test(core.text))) || (core.said && !/^(?:bold )?script l$/.test(core.said)) || core.operator || takesLimits(core) || /^(?:[𝔼ℙE]|Pr|Var|Cov)$/u.test(core.text.normalize('NFKC') === 'E' ? 'E' : core.text) || !words(base)) return false;
  let depth = 0;
  return script.kids.some((k, i) => { const sign = k.text || ''; if (/^[([{⟨]$/.test(sign)) depth++; else if (/^[)\]}⟩]$/.test(sign)) depth--; return !depth && i > 0 && i < script.kids.length - 1 && isRelation(k); });
};
/** Whether an index in an index has its end said before the outer one goes on: then the outer one says where it begins and ends as well, T_{η_R Ξ η_R}. */
const hasInnerEnds = (script) => script?.type === 'mrow' && !script.fenced && withInnerEnds(script).kids.some((k, i) => k !== script.kids[i]);
/** An arrow with an index or a star: "s to star t" would be a map to a star. */
const arrowOr = (x) => (x?.type === 'mo' && !x.said && ARROWS[x.text]) || words(endOf(x));
const index = (base, script) => (signsOnly(script, '!') ? `${words(base)} lower shriek` : `${arrowOr(base)} sub ${script.isNested || holdsEnds(script, below(withInnerEnds(script)), 'end sub') || isStated(base, script) || hasInnerEnds(script) || holdsChain(script) || isDivision(script) ? `quantity ${below(withInnerEnds(script))} end quantity` : `${below(withInnerEnds(script))}${isShort(script) ? '' : ' end sub'}`}`);

const edge = (x, last) => (x?.kids?.length ? edge(x.kids.at(last ? -1 : 0), last) : x?.type === 'mspace' ? undefined : x);
/** Whether a sign goes on with what stands before it. One alone in a cell stands in braces, so that TeX has no role for it. */
const isJoint = (x) => x?.role === 'rel' || x?.role === 'bin' || (x?.role === 'ord' && isRelation(x));
/** A cell of nothing but a sign that joins two things, ∝ or ⊃; dots and brackets join none. */
const isSignAlone = (x) => { const own = x?.type === 'mrow' ? x.kids.filter((k) => k.type !== 'mspace' && !(k.type === 'mrow' && !k.kids.length)) : [x]; return own.length === 1 && (own[0]?.type === 'mrow' ? isSignAlone(own[0]) : own[0]?.type === 'mo' && !/^[…⋯⋮⋱,;.:()[\]{}⟨⟩|∣‖!′]$/.test(own[0].text)); };
/** Whether a second formula begins in cell `i` of a display's line: a &= b & c &= d. */
function startsFormula(cells, i) {
  const next = i % 2 === 0 && i > 1 && i + 1 < cells.length && (wordsOrNone(cells[i]) ? cells[i] : cells[i + 1]);
  const last = edge(cells[i - 1], true);
  // the relation may have a column of its own: A & \propto & B is one formula
  return !!next && !!wordsOrNone(next) && cells.slice(0, i).some(Boolean) && !isJoint(edge(next)) && !isJoint(last) && !isSignAlone(cells[i - 1]);
}
const holdsArrow = (list) => list.some((x) => /^[→⟶]$/.test(x?.text || '') || (x?.type === 'mrow' && holdsArrow(x.kids)) || (/^m(under|over)/.test(x?.type) && /^[→⟶]$/.test(x.base?.text || '')));
/** A line that goes on with an arrow: ψ = a, → b r². In a sequence, A → B, → C, it is a map as the others. */
const inside = (x) => (x?.type === 'mrow' && !x.fenced && !x.named ? x.kids.flatMap(inside) : wordsOrNone(x) ? [x] : []);
/** B_1 & → γ/2, in a line of a table and in one alone: the arrow at the beginning of what is parted from B_1. */
function goesOnTo(x, last) {
  if (x?.type !== 'mrow' || !last) return x;
  const [first, ...more] = inside(x);
  const before = first && /^[→⟶]$/.test(first.text || '') && !first.said ? inside(last) : [];
  return before.length && !holdsArrow(before) && more.length && (more[0].type === 'mfrac' || converges(before, more)) ? { type: 'mrow', kids: [{ ...first, said: 'goes to' }, ...more] } : x;
}
/** (β_i)_{i ∈ I} &≔ b: the range ends before the relation in the next cell. */
function endsBeforeRelation(x, next) {
  if (!x || !next) return x;
  const own = inside(x);
  const last = own.at(-1);
  if (!/^msub(sup)?$/.test(last?.type) || last.isRelated || !countOf(last)) return x;
  const [first] = inside(next);
  return isRelation(first) || first?.text === '≔' ? { type: 'mrow', kids: [...own.slice(0, -1), { ...last, isRelated: true }] } : x;
}
const goingOn = (own, isLater, lines) => {
  const cells = own.map((x, i) => endsBeforeRelation(goesOnTo(x, own[i - 1]), own[i + 1]));
  const at = cells.findIndex((x) => wordsOrNone(x));
  const [first, ...more] = inside(cells[at]);
  if (at < (isLater ? 0 : 1) || !/^[→⟶]$/.test(first?.text || '') || first.said || (more[0]?.type !== 'mfrac' && holdsArrow([...more, ...cells.slice(at + 1), ...lines.flat()]) && !inside({ type: 'mrow', kids: lines.flat().filter(Boolean) }).some((x) => x.text === '='))) return cells;
  return cells.map((x, i) => (i === at ? { type: 'mrow', kids: [{ ...first, said: 'goes to' }, ...more] } : x));
};
const lineWords = (line, i = 0, lines = []) => { const cells = goingOn(line, i > 0, Array.isArray(lines) ? lines.slice(0, i) : []); return all(cells.flatMap((x, i) => [...(startsFormula(cells, i) ? [{ type: 'mspace' }] : []), ...(x ? [endedBefore(x, cells, i + 1)] : [])])); };
/** The cell of a line whose last fraction has its end said where the next cell goes on: 1 over 4 & (x + 1). */
const endedBefore = (x, cells, i) => {
  const next = cells.findIndex((c, n) => n >= i && wordsOrNone(c));
  const ended = (y) => (y?.type === 'mfrac' ? { ...y, hasEnd: true } : isPlainRow(y) ? { ...y, kids: [...y.kids.slice(0, -1), ended(y.kids.at(-1))] } : y);
  return next > 0 && !startsFormula(cells, next) && goesOn(cells, next) ? ended(x) : x;
};
const wordsOrNone = (x) => (x ? words(x) : '');

const isPlace = (x) => x?.type === 'mo' && x.text === '□';

/** Whether the rows of one column are a sum or a product broken into lines: one ends with a sign, or begins with one and goes on. */
const isBroken = (rows) => {
  const inLine = (x) => (x?.type === 'mrow' && !x.fenced && !x.named ? x.kids.flatMap(inLine) : !x || x.type === 'mspace' || (x.type === 'mtext' && !x.text.trim()) ? [] : [x]);
  const lines = rows.map(([x]) => inLine(x));
  return lines.some((l, i) => (i < lines.length - 1 && l.length > 1 && /^[+−×·⋅=]$/.test(l.at(-1).text || '')) || (i > 0 && l.length > 2 && /^[+×·⋅=]$/.test(l[0].text || '')));
};

/** Whether each line below the first begins with a relation or a sign that joins. */
const goesOnBelow = (rows) => {
  const first = (x) => (x?.type === 'mrow' && !x.fenced && !x.named ? x.kids.map(first).find(Boolean) : !x || x.type === 'mspace' || (x.type === 'mtext' && !x.text.trim()) ? null : x);
  return rows.slice(1).every(([x]) => { const sign = first(x); return !!sign && (sign.ties === 'rel' || (sign.type === 'mo' && /^(rel|bin)$/.test(sign.role))); });
};

/** What a brace is called by: a name of words broken into lines is one name. */
const nameOfBrace = (x) => {
  const isText = (y) => y?.type === 'mtext' || (y?.type === 'mrow' && y.kids.length > 0 && y.kids.every((k) => k.type === 'mspace' || isText(k)));
  const isName = x?.type === 'mtable' && x.rows.length > 1 && x.rows.every((r, i) => r.length === 1 && isText(r[0]) && (!i || /^\s*\p{Ll}/u.test(words(r[0])))) && !x.rows.slice(0, -1).some((r) => /[,;:.]\s*$/.test(words(r[0])));
  return isName ? x.rows.map((r) => words(r[0]).trim()).join(' ') : words(x);
};
/** Lines one after the other. A comma at the end of one is heard as the pause, but in brackets that go on it parts what they hold: [A, B] is no product. */
function joinLines(rows, told) {
  let open = 0;
  const signs = (x) => (x?.type === 'mo' ? [x.text] : x?.type === 'mrow' ? x.kids.flatMap(signs) : /^m(sub|sup|subsup)$/.test(x?.type) ? signs(x.base) : x && x.type !== 'mspace' ? [''] : []);
  return told.map((line, i) => {
    const all = rows[i].flatMap(signs);
    for (const c of all) open += /^[([{]$/.test(c) ? 1 : /^[)\]}]$/.test(c) ? -1 : 0;
    return `${line}${i === told.length - 1 ? '' : open > 0 && all.at(-1) === ',' ? ', ' : '; '}`;
  }).join('');
}

/** Whether two things without a line between them are one line of words, broken: "such that" over ∀s. */
const isBrokenLine = (x) => [x.top, x.bottom].some((y) => [y, ...(y?.kids || [])].some((k) => k?.type === 'mtext' && /\p{L}{2,}/u.test(k.text)));
/** Whether an array is a table of values: three columns and rows or more, all but a few rows begun in the first column, and no cell that begins or ends with a relation, as those of lines set below each other do. */
function holdsValues(rows) {
  const signs = (x) => (x?.type === 'mrow' ? x.kids.flatMap(signs) : wordsOrNone(x) ? [x] : []);
  return rows.length > 2 && rows[0].length > 2 && rows.filter((r) => wordsOrNone(r[0])).length > 0.8 * rows.length
    && rows.flat().every((c) => { const all = signs(c); return ![all[0], all.at(-1)].some((x) => x?.type === 'mo' && !/^[…⋯⋮⋱∗*()[\]{}⟨⟩|∣‖∥⦀]$/.test(x.text)); });
}

/** Where the lines of an array are drawn: "with a line after column 2 and row 1". */
function linesDrawn({ rows, columnLines = [], rowLines = [] }) {
  const all = (list, count) => list.length > 1 && list.length === count - 1;
  const told = [[columnLines, 'column', 'between all columns', rows[0].length], [rowLines, 'row', 'between all rows', rows.length]].filter(([list]) => list.length)
    .map(([list, what, every, count]) => (all(list, count) ? every : `after ${what} ${list.map((n) => n + 1).join(` and ${what} `)}`));
  return told.length ? `, with a line ${told.join(' and ')}` : '';
}
/** A → B and a ↦ b below it, set in an array: an arrow by itself between two things, in the same column of each row. */
const mapsInRows = (rows) => rows[0].some((_, n) => rows.every((r) => {
  const isArrow = (x) => /^[→⟶↦⟼↪↠]$/.test(inside(x)[0]?.text || '') && inside(x).length === 1;
  return isArrow(r[n]) && [r.slice(0, n), r.slice(n + 1)].every((side) => side.some(wordsOrNone)) && r.filter(isArrow).length === 1;
}));
const COLUMNS = (x) => Math.max(...x.rows.map((r) => r.length));
/** Whether the brackets round a table stand right beside a letter or another bracket. */
function isBesideFactor(table) {
  const isBeside = (k) => isLetterOrNumber(k) || k?.type === 'mover' || (k?.type === 'mrow' && !!k.fenced) || /^[()[\]]$/.test((/^m(sub|sup|subsup)$/.test(k?.type) ? stemOf(k) : k)?.text || '');
  const holds = (y) => {
    if (!y) return false;
    const list = y.kids || [];
    const at = list.findIndex((k) => k === table || (k.type === 'mrow' && k.fenced && k.kids.includes(table)));
    if (at >= 0) {
      const step = list[at] === table ? 1 : 0;
      // the brackets may be a list of their own
      if (!(step && list.length === 3)) return [[at - step, -1], [at + step, 1]].some(([from, to]) => isBeside(besideBlanks(list, from, to)));
    }
    const own = list.find((k) => k.kids?.length === 3 && k.kids[1] === table);
    if (own) return [-1, 1].some((to) => isBeside(besideBlanks(list, list.indexOf(own), to)));
    return partsOf(y).some(holds);
  };
  return holds(whole);
}
/** A table in brackets or between bars is a matrix; one column alone may be a pair or what is chosen of what, unless a matrix stands in the formula too. In braces it is none. */
function isMatrixIn(x, before, after) {
  if (x.lines || x.boxed || x.isOfSquares || ![before, after].every((k) => /^[()[\]|∣‖∥]$/.test(k.text || ''))) return false;
  const holds = (y) => !!y && ((y.type === 'mrow' && y.kids.some((k, i) => k.type === 'mtable' && !k.lines && COLUMNS(k) > 1 && /^[([]$/.test(y.kids[i - 1]?.text || '') && y.kids[i + 1]?.fence)) || partsOf(y).some(holds));
  // v = [1, 0, 0] is heard as what it is; S (F, 0) as S of two things
  return x.rows.length === 1 ? COLUMNS(x) > 1 && isBesideFactor(x) : COLUMNS(x) > 1 || holds(whole);
}
/** `isMatrix`: its places without an entry are told, or the entries behind them would be heard too far left. `isNamed`: it is told as a matrix. */
function tableWords(table, isMatrix, isNamed = false) {
  const { rows, lines, boxed, isOfSquares } = table;
  if (isOfSquares) return `a diagram of boxes; ${rows.map((r, i) => `row ${i + 1}: ${r.map((x) => (isPlace(x) ? 'blank' : words(x))).join(', ')}`).join('; ')}; end diagram`;
  if (rows.length * rows[0].length > 1 && rows.some((r) => r.some(isPlace)) && rows.every((r) => r.every((x) => isPlace(x) || !wordsOrNone(x)))) {
    // a skew diagram leaves places free
    const count = rows.map((r) => { const free = r.findIndex(isPlace); return `${r.filter(isPlace).length}${free > 0 ? ` after ${free} free` : ''}`; });
    return `a diagram of boxes; ${rows.length === 1 ? 'one row' : `${rows.length} rows`} of ${count.join(', ')}; end diagram`;
  }
  // a tableau: numbers in boxes, and no matrix
  if (boxed) return `a diagram of ${rows.length} row${rows.length === 1 ? '' : 's'}; ${rows.map((r, i) => { const to = r.findLastIndex((c) => wordsOrNone(c)); return `row ${i + 1}: ${r.slice(0, Math.max(1, to + 1)).map((c) => words(c) || 'blank').join(', ')}`; }).join('; ')}; end diagram`;
  const [name, end] = isNamed ? ['a matrix of', 'end matrix'] : ['a table of', 'end table'];
  // (A, B) typed with & is no pair, and behind a letter no argument of it
  if (rows.length === 1) return `${isNamed ? 'a matrix of 1 row: ' : ''}${rows[0].map((c, n) => `${words(c)}${table.columnLines?.includes(n) ? ', vertical line' : ''}`).filter(Boolean).join(', ')}${isNamed ? '; end matrix' : ''}`;
  // a column of a matrix says so: a pause alone would make a product of it; a long line may be broken in brackets too
  if ((!isMatrix || isBroken(rows)) && rows.every((r) => r.length === 1)) return joinLines(rows, rows.map((r) => words(r[0])));
  // a last line of an align that is empty and has its number all the same; behind a line without one it is the number of what stands above
  if (lines || (!isMatrix && mapsInRows(rows))) {
    const told = rows.map((...line) => lineWords(...line));
    return joinLines(rows, told.map((line, i) => (!i || /equation \([^()]*\)\s*$/.test(told[i - 1]) ? line.replace(/^\s*,?\s*(?=equation \([^()]*\)\s*$)/, 'blank, ') : line)));
  }
  // & a = b under a brace: the free column before it is none
  const isFree = (n) => !isMatrix && rows.every((r) => !wordsOrNone(r[n]));
  const told = rows.map((r) => r.filter((_, n) => !isFree(n)));
  // one formula broken into lines, each begun with &
  if (!isMatrix && told[0].length === 1 && goesOnBelow(told)) return joinLines(told, told.map((r) => words(r[0])));
  // u | = v + w: the sides of equations below each other, and no values
  if (!isMatrix && told[0].length === 2 && goesOnBelow([[], ...told.map((r) => [r[1]])])) return joinLines(told, told.map(lineWords));
  // x | = | 1, and a brace that one line opens and another closes
  if (!isMatrix && (statesInRows(told) || isOpenAcross(told))) return joinLines(told, told.map(lineWords));
  // of a square of arrows, whose ⇓ stand in the first and the third column
  const isSquare = told[0].length > 2 && told.some((r) => { const own = r.filter(wordsOrNone); return own.length > 1 && own.every((x) => /^(?:double )?(?:up|down|up down) arrow$/.test(words(x))); });
  const isGrid = isMatrix || isSquare || holdsValues(told);
  // the comma of a cell is that of the sentence, and parts nothing
  const endOf = (x) => (x?.type === 'mrow' ? endOf(x.kids.findLast((k) => k && k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim()))) : x);
  const bare = (c) => { const [said, end] = [words(c), endOf(c)]; return end?.type === 'mo' && /^[,;.]$/.test(end.text) ? said.replace(/ (?:comma|semicolon|period)$/, '') : said; };
  // c, ⋯, a over b below the a alone: heard without the two free places it would stand below the c
  const startsLate = (r) => r.length > 2 && r.findIndex((c) => wordsOrNone(c)) > 1;
  return `${name} ${rows.length} rows${linesDrawn(table)}; ${told.map((r, i) => { const last = r.findLastIndex((c) => wordsOrNone(c)); return `row ${i + 1}: ${r.map((c, n) => bare(c) || (isMatrix || ((isGrid || startsLate(r)) && n < last) ? 'blank' : '')).join(', ')}`; }).join('; ')}; ${end}`;
}

/** x & = & 1 in each row: the sign by itself in a column, with something on both sides. */
const statesInRows = (rows) => rows[0].length > 2 && rows[0].length < 6 && rows[0].some((_, n) => n > 0 && rows.every((r) => inside(r[n]).length === 1 && isRelation(inside(r[n])[0]) && !/^[→⟶←⟵↔⟷⇒⟹⇐⟸⇔⟺↦⟼↪↠]$/.test(inside(r[n])[0].text || '') && r.slice(n + 1).some(wordsOrNone)) && rows.some((r) => r.slice(0, n).some(wordsOrNone)));
/** Whether a bracket that one row opens is closed in a later one: the rows are one formula. */
function isOpenAcross(rows) {
  const signs = (x) => (x?.type === 'mo' ? [x.text] : x?.type === 'mrow' ? x.kids.flatMap(signs) : /^m(sub|sup|subsup)$/.test(x?.type) ? signs(x.base) : []);
  let depth = 0;
  const after = rows.map((r) => { for (const c of r.flatMap(signs)) depth += /^[([{]$/.test(c) ? 1 : /^[)\]}]$/.test(c) ? -1 : 0; return depth; });
  return after.at(-1) === 0 && after.slice(0, -1).every((n) => n > 0);
}

/** What a cell begins with, a word or a sign. */
const startOf = (x) => (x?.type === 'mrow' ? startOf(x.kids.find((k) => k && k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim()))) : x);
/** Whether a sign states something of its sides, outside of brackets: x = 0, not p(· | x). */
const holdsRelation = (x) => {
  if (x?.type !== 'mrow') return x?.type === 'mo' ? isRelation(x) || (x.role === 'rel' && !/^[|∣‖∥⦀:]$/.test(x.text)) : /^m(sub|sup|subsup)$/.test(x?.type) && holdsRelation(x.base);
  let depth = 0;
  return x.kids.some((k) => { const sign = (k?.base || k)?.text; if (/^[([{⟨]$/.test(sign || '')) depth++; else if (/^[)\]}⟩]$/.test(sign || '')) depth--; return !depth && !k?.fenced && holdsRelation(k); });
};
/** Whether the table at `i` stands behind a brace that nothing closes. */
function isBehindBrace(list, i) {
  let from = i - 1;
  while (list[from]?.type === 'mspace') from--;
  return list[i]?.type === 'mtable' && list[i].rows.length > 1 && list[from]?.text === '{' && !list.slice(i + 1).some((k) => k.text === '}');
}
/** Equations behind a brace, each with the place it holds in: −Δu = f, in Ω; u = 0, on ∂Ω. */
const isSystem = (list, i) => isBehindBrace(list, i) && !list[i].lines && (list[i].rows.every((r) => r.length < 4 && holdsRelation(r.find(wordsOrNone))) || statesInRows(list[i].rows));
/** The words a condition begins with, in the languages of tongue.js, whose mark may stand behind the author's own. */
const CONDITION = /^\s*(?:if|otherwise|else|when|for|si|sinon|pour|quand|falls|wenn|sonst|für|andernfalls|se|per|altrimenti|quando|caso|senão|para|cuando)(?:\ua78c|(?!\p{L}))/iu;
const beginsCondition = (x) => x?.type === 'mtext' || (x?.type === 'mi' && x.upright && [...x.text].length > 1 && CONDITION.test(x.text));
/** The + or − that is all a cell holds but for a stop, or ''. */
function signAlone(x) {
  if (x?.type === 'mo') return /^[+−-]$/.test(x.text) ? x.text : '';
  const kids = x?.type === 'mrow' ? x.kids.filter((k) => (k.type === 'mrow' ? k.kids.length > 0 : k.type !== 'mspace' && !/^\s*(?:[.,;]\s*)?$/.test(k.text ?? '?'))) : [];
  return kids.length === 1 ? signAlone(kids[0]) : '';
}
/** An aligned behind a brace is a system of equations; where each of its lines is a value with "if …" or "otherwise" behind it, it is the cases it looks like. */
function openCases(x) {
  if (!x || typeof x !== 'object') return;
  for (const key of ['base', 'script', 'low', 'high', 'top', 'bottom']) openCases(x[key]);
  for (const k of x.kids || (x.rows || []).flat()) openCases(k);
  (x.kids || []).forEach((table, i, list) => {
    if (table.type !== 'mtable' || !table.lines || table.rows.length < 2 || !isBehindBrace(list, i)) return;
    const rows = table.rows.map((r) => r.filter((_, n) => table.rows.some((line) => wordsOrNone(line[n]))));
    if (!rows.every(([value, x, ...more]) => !more.length && wordsOrNone(value) && !holdsRelation(value) && startOf(x)?.type === 'mtext' && CONDITION.test(startOf(x).text))) return;
    Object.assign(table, { rows, lines: false });
  });
}
/** Cases as authors type them in an array: 2 | if | x < 1, 1 | (x < 1), and a value that goes on in the next line with a − and has its condition there. */
function withConditions(rows) {
  const open = (x) => { const own = inside(x); return own.length > 4 && own[0].text === '(' && own.at(-1).text === ')' && own.filter((k) => /^[()]$/.test(k.text || '')).length === 2 && holdsRelation({ type: 'mrow', kids: own.slice(1, -1) }) ? { type: 'mrow', kids: own.slice(1, -1) } : null; };
  let out = rows;
  if (out.length > 1 && out.every((r) => r.length === 3 && wordsOrNone(r[0]) && inside(r[1]).length === 1 && beginsCondition(inside(r[1])[0]) && CONDITION.test(inside(r[1])[0].text))) out = out.map(([value, word, x]) => [value, { type: 'mrow', kids: [...inside(word), ...(x ? [x] : [])] }]);
  if (Math.max(...out.map((r) => r.length)) === 2 && out.some((r) => r.length === 1)) out = out.map((r) => (r.length === 1 ? [r[0], null] : r));
  if (out.some((r) => r.length !== 2)) return out;
  out = out.reduce((all, r) => {
    const last = all.at(-1);
    const first = inside(r[0]).find((k) => k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim()));
    if (last && !wordsOrNone(last[1]) && wordsOrNone(last[0]) && wordsOrNone(r[1]) && first?.type === 'mo' && /^[+−±·⋅×-]$/.test(first.text)) all[all.length - 1] = [{ type: 'mrow', kids: [last[0], ...inside(r[0]).slice(inside(r[0]).indexOf(first))] }, r[1]];
    else all.push(r);
    return all;
  }, []);
  if (!out.every((r) => r[1])) return rows;
  return out.length > 1 && out.every((r) => open(r[1])) ? out.map(([value, x]) => [value, open(x)]) : out;
}
/** The values and conditions of the table at `i` behind a brace that nothing closes, [[value, condition]]; null where it is a system of equations, or has no two columns. */
function casesAt(list, i) {
  const at = list[i]?.type === 'mspace' ? i + 1 : i;
  const table = list[at];
  if (!isBehindBrace(list, at) || table.lines) return null;
  const rows = withConditions(table.rows.filter((r) => r.some(wordsOrNone)).map((r) => r.filter((_, n) => table.rows.some((line) => wordsOrNone(line[n])))));
  // the condition typed behind its value, without &
  const isCondition = (x) => (x?.type === 'mrow' ? x.kids.some(isCondition) : x?.type === 'mtext' && CONDITION.test(x.text));
  if (rows.every((r) => r.length === 1 && isCondition(r[0]))) return rows;
  // x_{ij}, (i, j) ∈ I: parted by a comma or a \quad alone
  if (rows.every((r) => r.length === 1 && r[0].type === 'mrow')) {
    const inside = (x) => { const kids = x.kids.filter((k) => k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim())); return kids.length === 1 && kids[0].type === 'mrow' && !kids[0].fenced ? inside(kids[0]) : x; };
    const parted = rows.map(([cell]) => { const x = inside(cell); let depth = 0; const comma = x.kids.findIndex((k) => { const sign = (k.base || k).text || ''; if (/^[([{⟨]$/.test(sign)) depth++; else if (/^[)\]}⟩]$/.test(sign)) depth--; return !depth && /^\s*,\s*$/.test(k.text || ''); }); const at = comma < 0 ? x.kids.findIndex((k, n) => k.type === 'mspace' && n > 0 && holdsRelation({ type: 'mrow', kids: x.kids.slice(n + 1) })) : comma; return at < 1 ? null : [{ type: 'mrow', kids: x.kids.slice(0, at) }, { type: 'mrow', kids: x.kids.slice(at + 1) }]; });
    return parted.every((r) => r && !holdsRelation(r[0]) && holdsRelation(r[1])) ? parted : null;
  }
  if (!rows.every((r) => r.length === 2 && wordsOrNone(r[0]))) return null;
  // H_± = { a, + | b, −: what it is for each of the two signs
  if (rows.length === 2 && rows.every(([, x]) => signAlone(x)) && signAlone(rows[0][1]) !== signAlone(rows[1][1])) return rows;
  // u′ = f | in Ω are equations, and a &= b is one of them
  if (rows.every(([value]) => holdsRelation(value)) || rows.some(([, x]) => startOf(x)?.role === 'bin' || (startOf(x)?.type === 'mo' && isRelation(startOf(x))))) return null;
  // n \text{ even} is a condition as well
  const isStated = (x) => x?.type === 'mrow' && x.kids.some((k) => k.type === 'mtext' && !k.number && /\p{L}{2}/u.test(k.text));
  return rows.some(([, x]) => startOf(x)?.type === 'mtext' || holdsRelation(x)) || rows.every(([, x]) => isStated(x)) ? rows : null;
}
/** Whether the cases at `i` behind their brace are what a ∈ or ⊂ asks for. */
const isOfSets = (list, i) => { let at = i - 1; while (at >= 0 && (list[at].type === 'mspace' || list[at].text === '{')) at--; return /^[∈∉⊂⊆⊊]$/.test(list[at]?.text || ''); };
/** "a value in 2 cases; case 1: 1, if x is greater than 0; case 2: 0, otherwise; end cases": without its first words 2 − { … is "2 minus 2". */
function casesWords(rows) {
  const bare = (said) => said.trim().replace(/(?:\s*[.,;]| (?:comma|period|semicolon))+$/, '').replace(/^[\s,]+/, '').replace(/^(if|for|when|otherwise)[\s,]*,\s*/i, '$1 ').trim();
  return `a value in ${rows.length} cases; ${rows.map(([value, x], i) => {
    const condition = `${signAlone(x) ? 'for ' : ''}${bare(wordsOrNone(x))}`;
    return `case ${i + 1}: ${[bare(words(value)), !beginsCondition(startOf(x)) && !/^if\b/.test(condition) && holdsRelation(x) ? `if ${condition}` : condition].filter(Boolean).join(', ')}`;
  }).join('; ')}; end cases`;
}

/** lim with a line or an arrow drawn at it, as \varinjlim and \varlimsup do. */
function drawnLimit(x) {
  if (!/^m(under|over)$/.test(x.type) || x.base?.text !== 'lim') return '';
  if (/^[→⟶]$/.test(x.script?.text)) return 'direct limit';
  if (/^[←⟵]$/.test(x.script?.text)) return 'inverse limit';
  return x.accent ? `limit ${x.type === 'mover' ? 'superior' : 'inferior'}` : '';
}

/** ⋀_λ^{n−1} N_λ: the n−1-th exterior power, which counts nothing from λ on. */
const isPowerOfWedge = (x) => x.base?.text === '⋀' && x.low?.type === 'mi';

/** What a problem asks for, with its variables below it. */
const ASKS = /^(maximi[sz]e|minimi[sz]e|find|max\.|min\.)$/i;
/** How many limits are being told: what they go to is said behind "over". */
let limits = 0;
const below = (x) => { limits++; try { return words(asConditions(x)); } finally { limits--; } };
/** j ≥ 1 \\atop j ≠ a, and the same with \\stackrel: two conditions below a sum, and none is above a sign of the other. */
const asConditions = (x) => { const own = x?.type === 'mrow' && x.kids.length === 1 && !x.fenced ? x.kids[0] : x; const pair = own?.type === 'mfrac' && !own.bar ? [own.top, own.bottom] : own?.type === 'mover' && !own.accent ? [own.script, own.base] : []; return pair.length && pair.every((y) => y?.type === 'mrow' && holdsRelation(y)) ? { type: 'mtable', lines: true, rows: pair.map((y) => [y]) } : x; };
/** Names of what runs over what stands below them; of others, and of letters, that is a remark: L with "loss" below it is no L over it. */
const RANGES = /^(?:[EPVΣΠ\u{1d53c}\u2119]|E[a-z]*|Pr|Prob|P|Var|Cov|Tr|tr|Res|mean|median|med|avg|average|ave|mode|plim|ext\w*|crit|arg.*|ess.*|.*(?:lim|sup|inf|max|min|colim)|gcd|lcm|sum|prod|union|concat|pool|soft\w*|top.*|rank|span|proj|prox|conv|co|find|find\S*|m[ai][xn]im\w+|RMS|diag|every|each|all|avg\S*|osc|dist|vol|tr\S*|sort|agg\w*|vote)$/iu;
const RELATES = /[∈∉∋⊂⊆⊃⊇=∼~→⟶↓↑≤≥<>≠∣:]/;
const saysWhere = (x) => !!x && ((x.type === 'mo' && RELATES.test(x.text)) || [...(x.kids || []), ...(x.rows || []).flat(), x.base].some(saysWhere));
/** Whether what stands below `x` is what it goes over. */
const goesOver = ({ base, script }) => {
  if (base?.type === 'mrow' && base.kids.length === 1 && !base.named) return goesOver({ base: base.kids[0], script });
  const isSign = base?.type === 'mo' && !/^\p{L}+$/u.test(base.text);
  if (isSign || takesLimits(base) || base?.type === 'mrow') return true;
  if (base?.type !== 'mi' && base?.type !== 'mo') return base?.type !== 'mtext' || RANGES.test(base.text.trim()) || saysWhere(script);
  const name = base.text.normalize('NFKC').trim();
  return RANGES.test(name) || saysWhere(script) || ([...name].length > 1 && script?.type !== 'mtext');
};
/** What is below a limit with its arrows told, n goes to infinity; null where nothing tends to anything: i → j below a max may be an edge, and what a colimit runs over a map. */
function tending({ base, script }) {
  const name = (base?.type === 'mi' ? base.text : base?.base?.text || '').normalize('NFKC').trim();
  const isLim = /^p?lim(?: ?(?:sup|inf))?$/.test(name) && !/^(?:direct|inverse)/.test(drawnLimit(base));
  if (!isLim && !/^(?:lim|colim|(?:ess ?)?(?:sup|inf|max|min))$/.test(name)) return null;
  let isFound = false;
  const isCapital = (k) => k?.type === 'mi' && /^\p{Lu}$/u.test(k.text.normalize('NFKC'));
  const tell = (x) => {
    if (x?.type === 'mtable') return { ...x, rows: x.rows.map((r) => r.map(tell)) };
    if (x?.type !== 'mrow' || x.fenced) return x;
    const kids = x.kids.map(tell);
    const sides = new Map();
    kids.forEach((k, i) => {
      if (k.type !== 'mo' || !/^[→⟶↓↘↑↗]$/.test(k.text) || (k.said && k.said !== 'goes to')) return;
      const [last, next, more] = [besideBlanks(kids, i, -1), besideBlanks(kids, i, 1), kids[i + 2]];
      const goal = /^[−+-]$/.test(next?.text || '') ? more : next;
      if (!last || !goal || (isLim ? isCapital(last) && isCapital(goal) : stemOf(goal)?.type !== 'mn' && goal.text !== '∞')) return;
      kids[i] = { ...k, said: 'goes to' };
      isFound = true;
      // ε ↓ 0
      if (/^[↓↘↑↗]$/.test(k.text) && goal.text !== '∞') sides.set(goal, { type: 'mo', text: '\u2063', said: /^[↓↘]$/.test(k.text) ? 'from above' : 'from below' });
    });
    return { ...x, kids: kids.flatMap((k) => (sides.has(k) ? [k, sides.get(k)] : [k])) };
  };
  const told = tell(script);
  return isFound ? told : null;
}
/** max with ≤_{lex} below it: by what order, and over nothing. */
const isByOrder = (x) => { const [first, ...more] = kidsIn(x.script); return x.base?.type !== 'mo' && !more.length && /^[<≤⩽≺⪯≼>≥⩾≻⪰≽⊂⊆]$/.test(stemOf(first)?.text || ''); };
const HOLDS = /^[≠<>≤≥⩽⩾∈∉⊂⊆⊊∤≺≻]$/;
const holdsCondition = (x) => !!x && ((x.type === 'mo' && HOLDS.test(x.text)) || [...(x.kids || []), ...(x.rows || []).flat(), x.base].some(holdsCondition));
/** A sum with a condition above it, where the upper end stands, or below a sum that has both ends already: { of, low, high, where }, or null. */
function sumWhere(x) {
  const one = (y) => (y?.type === 'mrow' && !y.fenced && y.kids.filter((k) => k.type !== 'mspace').length === 1 ? one(y.kids.find((k) => k.type !== 'mspace')) : y);
  const isSumSign = (y) => y?.type === 'mo' && takesLimits(y);
  if (/^m(?:underover|subsup)$/.test(x.type)) return isSumSign(x.base) && holdsCondition(x.high) ? { of: x.base, low: x.low, high: null, where: x.high } : null;
  if (!/^m(?:under|sub)$/.test(x.type) || x.accent || !holdsCondition(x.script)) return null;
  const inner = one(x.base);
  return /^m(?:underover|subsup)$/.test(inner?.type) && isSumSign(inner.base) && !holdsCondition(inner.high) ? { of: inner.base, low: inner.low, high: inner.high, where: x.script } : null;
}
const wordsOfSum = ({ of, low, high, where }) => `the ${words(of)} ${high ? `from ${words(low)} to ${words(high)}` : `over ${words(low)}`}, where ${words(where)}, of`;
const over = (x) => (tending(x) ? `the ${words(x.base)} as ${below(tending(x))} of` : isByOrder(x) ? `${words(x.base)} with ${remark(x.script).replace(/^is /, '')} below,` : ASKS.test(x.base?.text?.trim() || '') ? `${words(x.base)} over ${below(x.script)},` : `the ${words(x.base)} over ${below(x.script)} of`);
/** Whether what stands below says over what the sign above it goes: a sum, a limit, a name of the author's as Res and minimize, and a capital sigma for a sum. */
const runsOver = (x) => {
  if (takesLimits(x)) return true;
  if (/^m(sub|sup|subsup|under|over)$/.test(x?.type)) return runsOver(x.base);
  if (x?.type === 'mrow') { const kids = x.kids.filter((k) => k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim())); return kids.length > 0 && kids.every((k) => k.type !== 'mo' && runsOver(k)); }
  return /^m(i|o|text)$/.test(x?.type) && (/\p{L}{2,}/u.test(x.text || '') || /^[ΣΠ𝔼ℙ𝐄𝐏𝖤𝖯]$/u.test(x.text || '') || /^[ΣΠ]$/.test((x.text || '').normalize('NFKC')));
};
/** The mean typed as a plain letter with what is drawn below it, E and x ∼ p; of the matrix E with n × m below that is the size. */
const runsOverAll = (x) => /^[EP]$/.test(x.base?.text?.normalize('NFKC') || '') && !kidsIn(x.script).some((k) => k.type === 'mtext' || k.text === '×' || (k.type === 'mn' && kidsIn(x.script).length === 1));
const kidsIn = (x) => (x?.type === 'mrow' ? x.kids : [x]);
// ∏′ leaves some of its factors out: the prime is no v up to which it goes, nor the star of max*, a max of its own
/** The (1) of \prod^{(1)}, which tells it from another product: nothing goes up to it. */
const isLabelled = (high) => high?.type === 'mrow' && high.kids.length > 2 && high.kids[0].text === '(' && high.kids.at(-1).text === ')';
const isPrimedSum = (x) => !!x.low && (isLabelled(x.high) || /^[′″]$/.test(x.high?.text || '') || (x.base?.type === 'mi' && /^[∗*⋆]$/.test(x.high?.text || '')));
// and the upper integral ∫_X^∗ goes to no star, nor the box product to a box
const fromTo = (x) => (sumWhere(x) ? wordsOfSum(sumWhere(x)) : isPowerOfWedge(x) ? `${words(x.base)} sub ${words(x.low)} superscript ${words(x.high)}${isShort(x.high) ? '' : ' end superscript'}` : x.base?.type !== 'mi' && /^[*∗⋆•∙□]$/.test(x.high?.text || '') ? `the ${words(x.base)} superscript ${words(x.high)} over ${words(x.low)} of` : isPrimedSum(x) ? `the ${words(x.base)} ${isLabelled(x.high) ? 'superscript ' : ''}${words(x.high)} over ${words(x.low)} of` : `the ${words(x.base)} from ${words(x.low)} to ${words(x.high)} of`);

/** The counts of {y_mj}_{m=1,j=1}^{M,J}, one for each letter: [{ of, from, to }], or null. */
function countsOf(low, high) {
  const thingsOf = (x) => (x.type === 'mrow' ? x.kids : [x]).filter((k) => k.type !== 'mspace').reduce((all, k) => { if (k.text === ',') all.push([]); else all.at(-1).push(k); return all; }, [[]]);
  const [starts, ends] = [low, high].map(thingsOf);
  const isOne = (k) => k.length === 1 && k[0].type !== 'mo';
  if (starts.length < 2 || starts.length !== ends.length || !ends.every(isOne) || !starts.every((k) => k.length === 3 && k[1].text === '=' && isOne([k[0]]) && isOne([k[2]]))) return null;
  return starts.map(([of, , from], i) => ({ of, from, to: ends[i][0] }));
}
/**
 * What a list is counted by, (a_n)_{n=1}^∞ or {x_i}_{i∈I}, as { of, from, to }
 * or { of, among }; null for other scripts. A letter counts only with both
 * ends: E_{x∈X} is a mean. A bar without another one, f|_{x=0}^1, tells what is
 * put in for x.
 */
/** Concat and Mix, the names of what is done to several things; sin and log are functions. */
const isNameOfWork = (text) => /^\p{L}{3,}$/u.test(text || '') && !/^(?:(?:arc|ar)?(?:sin|cos|tan|cot|sec|csc)h?|log|exp|erf|sgn|det|dim|ker|gcd|deg|arg|hom)$/i.test(text);
function countOf(x) {
  const [low, high] = x.type === 'msubsup' ? [x.low, x.high] : x.type === 'msub' ? [x.script, null] : [];
  if (low?.type !== 'mrow' || x.isRange || (x.type === 'msubsup' && (!high || high.isOfIndex))) return null;
  if (barOf(x) === 'power') return null;
  // ρ_{t=0}^{loop} is that of the loop at the time 0: nothing goes up to a word
  if (high && isWordy(high)) return null;
  const last = (x.base?.type === 'mrow' ? x.base.kids.at(-1) : x.base)?.text || '';
  // ∥_{k=1}^K h_k and \operatorname{mix}_{n=1}^4 b_n go through all of them, and are no power
  const runs = !!high && ((x.base?.type === 'mi' && x.base.operator && [...x.base.text].length > 2 && !takesLimits(x.base)) || (x.base?.type === 'mo' && /^[‖∥]$/.test(x.base.text) && !x.pair && !x.base.pair)) && low.kids.filter((k) => k.type !== 'mspace')[1]?.text === '=';
  if (!/^[)\]}⟩]$/.test(last) && !(high && x.pair) && !(high && x.base?.type === 'mi' && (!x.base.operator || isNameOfWork(x.base.text)) && !takesLimits(x.base)) && !x.isCounted && !runs) return null;
  // C[z_{i,r}]_{i ∈ I}^{1 ≤ r ≤ m}
  const parts = (y) => (y?.kids || []).filter((k) => k.type !== 'mspace');
  if (high && /^[)\]}⟩]$/.test(last) && parts(low)[1]?.text === '∈' && parts(high).length > 4 && [1, 3].every((n) => /^[<≤⩽]$/.test(parts(high)[n].text || '')) && !parts(high).slice(5).some((k) => k.type === 'mo')) return { within: [low, high] };
  if (high && countsOf(low, high)) return { each: countsOf(low, high) };
  const at = low.kids.findIndex((k) => k.type === 'mo' && /^[=∈]$/.test(k.text));
  const [of, end] = [low.kids.slice(0, at), low.kids.slice(at + 1)];
  if (at < 1 || !end.length || (low.kids[at].text === '=') !== !!high) return null;
  if (end.some((k) => k.type === 'mo' && (/^[,;:|∣]$/.test(k.text) || isRelation(k))) || of.some((k) => k.type === 'mo' && !/^[,…⋯]$/.test(k.text))) return null;
  const row = (kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids });
  return { of: row(of), ...(high ? { from: row(end), to: high } : { among: row(end) }), isFollowed: !!x.isRelated || runs };
}
/** (B)^{-1}_{ij}, an entry of the inverse: "sub i j to the minus 1" would be one over an entry. */
const isEntryOfInverse = ({ type, base, low, high }) => type === 'msubsup' && /^[)\]]$/.test((base?.type === 'mrow' ? base.kids.at(-1) : base)?.text || '') && high?.type === 'mrow' && high.kids.length === 2 && /^[−-]$/.test(high.kids[0].text || '') && high.kids[1].text === '1'
  && low?.type === 'mrow' && low.kids.filter((k) => k.type === 'mi' || k.type === 'mn').length > 1 && low.kids.every((k) => k.type === 'mi' || k.type === 'mn' || k.text === ',');
/** Whether what comes behind a count would sound like more of it. */
const isLongCount = (count) => !!count.within || count.isFollowed || !isSimple(count.to || count.among) && !['msub', 'msup', 'msubsup'].includes((count.to || count.among).type);
const counted = (x, count) => count.within ? `${words(x.base)}, for ${count.within.map(words).join(' and ')} end range` : count.each ? `${words(x.base)}, for ${count.each.map((c) => `${words(c.of)} from ${words(c.from)} to ${words(c.to)}`).join(' and ')} end range` : `${words(x.base)}, for ${words(count.of)} ${count.to ? `from ${words(count.from)} to ${words(count.to)}` : `in ${words(count.among)}`}${isLongCount(count) ? ' end range' : ''}`;

/**
 * What a bar with two scripts says: `at` two values, |_{n=60}^{m=1/40}; `on` a
 * part, σ|_V^k; `power` of what stands between two bars, |A|²_{x=a}; else
 * `range`. '' when it is no bar.
 */
function barOf(x) {
  if (x.type !== 'msubsup' || !x.low || !x.high || x.base?.type !== 'mo' && !(x.base?.type === 'mrow' && x.base.kids.length > 2)) return '';
  const bar = x.base.type === 'mrow' ? x.base.kids.at(-1) : x.base;
  if (bar.type !== 'mo' || !/^[|∣‖∥⦀]$/.test(bar.text)) return '';
  const leftOf = (y) => { const at = (y.kids || []).findIndex((k) => k.text === '='); return at < 0 ? null : words({ type: 'mrow', kids: y.kids.slice(0, at) }); };
  const [low, high] = [leftOf(x.low), leftOf(x.high)];
  if (x.pair || x.base.type === 'mrow') return low !== null && x.high.type === 'mn' ? 'power' : '';
  if (!/^[|∣]$/.test(bar.text)) return '';
  if (bar.isRestriction || (x.isUnsolved && !(low !== null && high !== null))) return 'on';
  if (low !== null && high !== null && low !== high) return 'at';
  const letter = x.low.type === 'mrow' ? x.low.kids[0] : x.low;
  return low === null && high === null && /^\p{Lu}$/u.test((letter?.base || letter)?.text?.normalize('NFKC') || '') ? 'on' : 'range';
}

/** How many fractions with an end of their own are being said: in one, "over" is its line only. */
let fractions = 0;
/** What the parts of the formula at hand were said with, outside and in such fractions, in a line and in a script: a script is asked for more than once, and so would each in it be, twice as often with each level. */
let told = null;

function words(x) {
  if (!x) return '';
  if (x.said) return x.said;
  if (told) {
    const known = told[(fractions ? 1 : 0) + (limits || raised ? 2 : 0)];
    let s = known.get(x);
    if (s === undefined) known.set(x, s = wordsOf(x));
    return s;
  }
  told = Array.from({ length: 4 }, () => new Map());
  whole = x;
  needsEnds = null;
  try { return words(x); } finally { told = whole = null; fractions = 0; }
}

function wordsOf(x) {
  const limit = drawnLimit(x);
  if (limit) return limit;
  switch (x.type) {
    case 'mi': if (isDoubleStruck(x)) return `blackboard ${words({ ...x, face: '' })}`; return ((x.isUnit || x.isNumbered) && x.text) || sheafName(x.text) || micro(x.text) || wordInFace(x.text) || ([...x.text].length > 1 && /^(?:-?_*\p{Script=Latin}+(([ .-]|_+)\p{Script=Latin}+)*_*|[A-Za-z]{2,4}\d{1,2})$/u.test(x.text) ? (x.operator && OPERATORS[withoutAccents(x.text)]) || withoutAccents(x.text, /^(máx|mín|ínf|sup)$/) : signs(x.text));
    case 'mn': { const plain = x.text.normalize('NFKC'); return plain === x.text ? plain : faceWord([...x.text][0]) + plain; }
    case 'mo':
      // a sign that has a name but no character
      if (/^[A-Za-z]{2,}( [A-Za-z]+)+$/.test(x.text)) return x.text;
      return fractions && x.text === '/' ? 'slash' : signs(x.text);
    // \mbox{K}_1 is a function, k₁ a number
    case 'mtext': if (x.meant) return x.meant; if (/^\s*[\^ˆ]\s*$/.test(x.text)) return 'caret'; if (/^\s*[A-Z]\s*$/.test(x.text)) return x.isUnit ? x.text.trim() : `capital ${x.text.trim()}`; return x.number ? `, equation (${x.number})` : x.text.replace(/[\u{1d400}-\u{1d7ff}]/gu, (c) => c.normalize('NFKC')).replace(/[①-⑳Ⓐ-⓪]/gu, (c) => ` circled ${c.normalize('NFKC').replace(/^[A-Z]$/, 'capital $&')} `).replace(/(?<=\s)=+(?=\s)/g, 'equals').replace(/␣/g, ' visible space ').replace(/ +/g, ' ').trim().replace(NAMED_STOP, '$&\u2060');
    case 'mspace': return ',';
    // the parentheses of a binomial are part of "choose"
    case 'mrow': if (isDividedOut(x)) return `slash quantity ${words(x.kids[1])} end quantity`; if (x.isWord) return x.kids.map((k) => k.text).join(''); if (x.named) return `${x.named} ${all(x.kids.slice(1, -1))}${x.hasEnd || holdsMore(x) ? ` end ${x.named}` : ''}`; if (isBinomial(x)) { const [open, choose, close] = binomialWords(x); const inner = `${chosen(x.kids[1].top)} ${choose} ${chosen(x.kids[1].bottom)}`; return isClosedBinomial(x) ? `${open} ${inner} ${close}` : inner; } return all(x.kids);
    case 'mfrac': {
      const isShortOne = x.bar && !x.hasEnd && !fractions && isSimple(x.top) && isSimple(x.bottom);
      if (!isShortOne && x.bar) fractions++;
      const [top, bottom] = [words(withRootEnded(x.top)), words(x.bottom)];
      if (!isShortOne && x.bar) fractions--;
      // \genfrac with a drawing above the number that the page does not show
      if (!x.bar && (!top || !bottom)) return top || bottom;
      // \atop breaks a line of words
      if (!x.bar) return isBrokenLine(x) ? `${top} ${bottom}` : `${top} above ${bottom}`;
      if (isRule(x)) return `the rule ${top || 'without premise'} gives ${bottom} end rule`;
      return isShortOne ? `${top} over ${bottom}` : `the fraction ${top} over ${bottom} end fraction`;
    }
    case 'menclose':
      if (x.notation === 'box') return `boxed ${words(x.base)} end boxed`;
      return `crossed out ${words(x.base)}${isSimple(x.base) && !x.hasEnd ? '' : ' end crossed out'}${x.to ? `, becomes ${words(x.to)},` : ''}`;
    case 'msqrt': return `the square root of ${words(x.hasEnd || !isSimple(x.base) ? withRootEnded(x.base) : x.base)}${isSimple(x.base) && !x.hasEnd ? '' : ' end root'}`;
    case 'mroot': {
      const degree = words(x.script);
      return `the ${{ 2: 'square', 3: 'cube' }[degree] || `${degree}-th`} root of ${words(x.base)}${isSimple(x.base) && !x.hasEnd ? '' : ' end root'}`;
    }
    // max^+ is a max of its own, and goes to no plus
    // J^k{}^T J^k is no J^{(k^T)}
    case 'msup': if (/^m(sup|subsup)$/.test(x.base?.type) && !x.said && !isMark(x.script) && x.script.upper) { const k = x.base.type === 'msup' ? 'script' : 'high'; if (x.base[k].upper && !x.base[k].isLong && !isMark(x.base[k])) return words({ ...x, base: { ...x.base, [k]: { ...x.base[k], isLong: true } } }); }
      return takesLimits(x.base) && x.base.type === 'mi' && !isMark(x.script) ? `${words(x.base)} superscript ${upperIndex(x.script)} end superscript` : takesLimits(x.base) && isLabelled(x.script) ? `the ${words(x.base)} superscript ${words(x.script)} of` : takesLimits(x.base) && !isMark(x.script) && !(x.script.upper && x.base.called) ? `the ${words(x.base)} to ${words(x.script)} of` : power(x.base, x.script, x.hasEnd);
    case 'msub': if (x.base?.type === 'mo' && /^(?:restricted to|evaluated at)$/.test(x.base.said || '')) return `${x.base.said} ${x.script.type !== 'mrow' && !x.isCalled ? words(x.script) : `quantity ${words(x.script)} end quantity`}`; return countOf(x) ? counted(x, countOf(x)) : takesLimits(x.base) && !isNumberedMap(x) ? over(x) : index(x.base, x.script);
    case 'msubsup':
      // 1.2\pm_{0.2}^{0.3}: "to the 0.3" would raise it
      if (x.base?.text === '±' && [x.high, x.low].every((y) => y.type === 'mn')) return `${words(x.base)}, ${words(x.high)} above and ${words(x.low)} below`;
      // and so would 15.51_{0.98}^{0.95}
      if (areErrors(x)) return `${words(x.base)} with ${words(x.high)} above and ${words(x.low)} below`.trim();
      if (countOf(x)) return counted(x, countOf(x));
      if (takesLimits(x.base)) return fromTo(x);
      if (isRelation(x.base) && !isMark(x.high)) return `${named(x.base)} with ${remark(x.high)} above and ${remark(x.low)} below`;
      // the errors of a number: "1.2 plus 0.3 minus 0.2" is 1.3
      if (startsWith(x.high, '+') && startsWith(x.low, '−') && (!words(x.base) || /\d$/.test(words(x.base)))) return `${words(x.base)} with ${words(x.high)} above and ${words(x.low)} below`.trim();
      // the bounds of an integral that is solved, behind its bracket or a bar
      if (barOf(x) === 'at') return `${words(x.base)} evaluated at ${words(x.low)} and ${words(x.high)}`;
      if (barOf(x) === 'on') return `${words(x.base)} sub ${words(x.low)}${isShort(x.low) ? '' : ' end sub'} superscript ${words(x.high)}${isShort(x.high) ? '' : ' end superscript'}`;
      if (barOf(x) === 'power') return `${power(x.base, x.high)} at ${words(x.low)}`;
      if (isEntryOfInverse(x)) return `${power(x.base, x.high)} sub ${words(x.low)} end sub`;
      if (x.isRange || barOf(x)) return `${words(x.base)} evaluated from ${words(x.low)} to ${words(x.high)}`;
      // {\downarrow}_≼^∘: "sub precedes or equals circle" would have both below
      if (x.high.text === '∘' && x.low.type === 'mo') return `${words(x.base)} sub ${words(x.low)} end sub superscript circle`;
      return power({ type: 'msub', base: x.base, script: isSigned(x.low) ? { ...x.low, isLong: true } : claimsPower(x) && endsWithShort(x.low, true) ? { ...x.low, isNested: true } : x.low }, x.high, x.hasEnd);
    case 'munderover': return isRelation(x.base) ? `${named(x.base)} with ${remark(x.high)} above and ${remark(x.low)} below` : fromTo(x);
    case 'munder':
      if (isBrace(x)) return `${part(x)},`;
      if (isBrace(x.base)) return `${part(x.base)}, labelled ${nameOfBrace(x.script)},`;
      if (ARROWS[x.script?.text] && x.script.accent) return `${words(x.base)} with ${ARROWS[x.script.text]} below`;
      if (sumWhere(x)) return wordsOfSum(sumWhere(x));
      if (!x.accent && x.base?.type === 'mover' && !x.base.accent && isRelation(x.base.base)) return `${named(x.base.base)} with ${remark(x.base.script)} above and ${remark(x.script)} below`;
      if (!x.accent && isSum(x.base)) return `the part ${words(x.base)} end part, labelled ${nameOfBrace(x.script)},`;
      if (x.accent && !/^[_\u0332\u00af\u203e\u2015]?$/.test(x.script?.text || '')) return accented(x.base, `with ${ACCENTS[x.script.text] || words(x.script)} below`);
      return x.accent && (x.base?.type === 'mo' || isFigures(x.base)) ? `underlined ${words(x.base)}` : x.accent ? accented(x.base, 'underlined') : (isRelation(x.base) || x.base.role === 'rel' || !((runsOver(x.base) && goesOver(x)) || runsOverAll(x)) ? `${named(x.base)} with ${remark(x.script)} below` : over(x));
    case 'mover':
      if (!x.accent && takesLimits(x.base) && isLabelled(x.script)) return `the ${words(x.base)} superscript ${words(x.script)} of`;
      // \hat{\imath}: the mark stands where the dot was
      if (x.accent && /^[ıȷ]$/.test(x.base?.text || '')) return words({ ...x, base: { ...x.base, text: x.base.text === 'ı' ? 'i' : 'j' } });
      if (x.hasEnd && isDotted(x)) return `${words(x.base)} with dot above`;
      // A \vec{\times} B: "times vector B" would be of the vector B
      if (isJoining(x) && /^[→⟶\u20d7⃗←⟵]$/.test(x.script.text || '')) return `${words(x.base)} ${/[←⟵]/.test(x.script.text) ? 'with left arrow above' : 'with arrow above'}`;
      if (isBrace(x)) return `${part(x)},`;
      if (isBrace(x.base)) return `${part(x.base)}, labelled ${nameOfBrace(x.script)},`;
      if (x.base?.type === 'munder' && isRelation(x.base.base)) return `${named(x.base.base)} with ${remark(x.script)} above and ${remark(x.base.script)} below`;
      if (x.accent && x.base?.text === '=' && ACCENTS[x.script.text] === 'tilde') return 'is approximately equal to';
      if (x.isLabelBelow) return `${named(x.script)} labelled ${words(x.base)}`;
      if (x.isToldWhole) return words(x.base);
      return x.accent && isRelation(x.base) ? `${named(x.base)} with ${ACCENTS[x.script.text] || words(x.script)} above` : x.accent ? accented(x.base, x.script.said || ACCENTS[x.script.text] || words(x.script)) : `${named(x.base)} with ${NAMED[x.script.text] && !isRelation(x.base) ? NAMED[x.script.text] : remark(x.script)} above`;
    case 'mtable': return tableWords(x);
    default: return '';
  }
}

/** An accent over more than one sign says where it begins and ends: x ⊗ ȳ is not the bar over x ⊗ y. */
/** A number of several digits, by itself: 81.5. */
const isFigures = (x) => (x?.type === 'mrow' && x.kids.length === 1 ? isFigures(x.kids[0]) : /^m(n|text)$/.test(x?.type || '') && /^\s*\d[\d.,]*\d%?\s*$/.test(x.text));
function accented(base, name) {
  const one = isSimple(base) || (/^m(over|under)$/.test(base.type) && base.accent && isSimple(base.base));
  const isSign = /(?:arrow|harpoon|triangle|star|asterisk|comma|annuity symbol)$/.test(name);
  if (one) return `${words(base)} ${isSign ? `with ${name} above` : name}`;
  // "dot" behind the end would multiply it with what follows
  return `quantity ${words(base)} end quantity ${name === 'dot' ? 'with dot above' : isSign ? `with ${name} above` : name}`;
}

/** The formula in words; \farcs types the unit and its point alone, between digits of the text. */
const wholeWords = (x) => { const unit = unitOverPoint(x); return unit ? `${power(null, unit).replace(/^superscript /, '')} point` : words(x); };
/** M × period: a word of the author's, no full stop. */
const NAMED_STOP = /(?:^| )(?:period|comma|semicolon|colon)$/;
const STOPS = { period: '.', comma: ',', semicolon: ';', colon: ':' };
/** The formula in words, on one line; what ends it, or its number, is no sign to be named: a full stop or a comma is one behind the words, where a voice pauses. */
const speechKept = remembered((x) => wholeWords(x).replace(/\s+/g, ' ').replace(/ ; next,/g, '; next,').replace(/(\s*,)+/g, ',').replace(/,(?=\.(?!\d))/g, '').replace(/,(?= *;)/g, '').replace(/ *([.,]),? (?=equation \()/g, '$1 ').replace(/(^|;)[\s,]+/g, '$1 ').replace(/(?<!\b(?:type|fat|triple|dash)) (period|comma|semicolon|colon)(?:,( equation \([^()]*\))|,?(?=;|$))/g, (said, c, number, at, all) => (c === 'colon' && !number && (at + said.length < all.length || /\bcolon\b/.test(all.slice(0, at))) ? said : number ? STOPS[c] + number : at && at + said.length === all.length ? STOPS[c] : '')).trim().replace(/,{2,}$/, ',').replace(/\u2060/g, ''));
// by its own name, which the log and the tests know a rule by
function speech(x) { return speechKept(x); }

/** Whether a word is no function though it is spelt as one: the tg of an index. */
const isMisnamed = (x) => x.type === 'mi' && !x.operator && /^(co?)?tg$/.test(x.text);

module.exports = { openCases, startsFormula, areObjects, isBrokenLine, binomialWords, isClosedBinomial, closeBinomials, isBeforeSum, isDoubleStruck, endsWithProduct, claimsPower, areErrors, isEntryOfInverse, microOf, countOf, isAdded, holdsMore, delimited, isBinomial, isSumIn, isDividedOut, isPrimedSum, isLongBinomial, isFactor, goesOn, isZeroOne, barOf, isLongCount, sumWhere, isOfSets, casesAt, tending, lookForDots, tellSans, isJoint, isMisnamed, isOpen, isOrdinal, isVariant, leadsToSum, speech, tellApart, tellBold, tends, isAlwaysBold, wordOf: signs, wordInFace, upperIndex, negated, isRule, isSigned };
