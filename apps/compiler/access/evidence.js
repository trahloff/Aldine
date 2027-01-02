/**
 * Words that claim a meaning need a reason in the paper: x ∼ y "is distributed
 * as" where a law follows, a ≻ b "is preferred to" where preferences are
 * spoken of. Without one a sign has its name, "tilde" and "curly greater
 * than", which is dull and never false.
 */

const { WIDEST } = require('./brackets.js');
const { negated } = require('./speech.js');
const { speaksOf } = require('./foreign.js');
const { partsOf } = require('./nodes.js');

const isSign = (x, signs) => x?.type === 'mo' && signs.includes(x.text);
/** Exists ⊕ Density: words, which have no sum. */
const isWordAlone = (k) => /^\p{L}{3,}$/u.test(plain(k)) && !GROUP.test(plain(k)) && !FUNCTION.test(plain(k));
/** The sign below a stroke, the ≻ of ⊁. */
const unstruck = (x) => (x?.type === 'mo' ? x.text.normalize('NFD').replace(/(?<=.)\u0338$/u, '') : '');
const isStruck = (x) => unstruck(x) !== (x?.text || '').normalize('NFD') && x?.type === 'mo';
const stem = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x);
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const plain = (x) => (stem(x)?.text || '').normalize('NFKC');
const holds = (x, is) => is(x) || partsOf(x).some((y) => holds(y, is));

/** What a paper speaks of. Each is looked for once, and only when a sign asks for it. */
const REASONS = {
  scales: /\bscal(?:es?|ed|ing)\s+(?:\w+\s+)?(?:as|like|with)\b|\b(?:grows?|decays?|diverges?|vanish\w*|behaves?|goes|varies)\s+(?:as|like)\b|\bof (?:the )?order (?:of|unity)\b|\border[- ]of[- ]magnitude|\bpower[- ]law\b/i,
  // an "asymptotic observer" alone is no reason
  isAsymptotic: /\basymptotically\s+(?:equal|equivalent|as|for)\b|\basymptotics\b|\basymptotic\s+(?:expansions?|equalit\w+|formulas?|formulae|behaviou?rs?|relations?|equivalence|value|limits?|form|growth|estimates?)\b/i,
  isAsymptoticallyEquivalent: /\basymptotically\s+(?:equivalent|equal)|\basymptotic\s+equivalence|\bratio\b[^.]{0,60}\b(?:tends?|converges?|goes)\s+to\s+(?:1|one|unity)\b/i,
  isOrderOfMagnitude: /\border[- ]of[- ]magnitude|\bof (?:the )?order\b/i,
  // quantities that are measured, of which one may be near 0
  isMeasured: /\b(?:redshifts?|temperatures?|galax(?:y|ies)|telescopes?|spectromet\w+|luminosit\w+|magnetic\s+fields?|electrons?|photons?|neutrinos?|[GMk]eV|lasers?|cosmolog\w+)\b/i,
  isOrthogonal: /\borthogonal|\bperpendicular|\borthonormal|\btransverse\b/i,
  hasLeast: /\bbottom\b|\bfals(?:ity|um)\b|\b(?:least|smallest|minimum)\s+element\b|\binconsisten|\babort|\b(?:outputs?|returns?|rejects?|denote[sd]?|value|symbol)\s+⊥|\bpropositional\b|\bintuitionistic\b|\blattices?\b|\bundefined\b/i,
  isParallel: /\bparallel\s+(?:to|lines?|vectors?|planes?|sides?|surfaces?)\b|\b(?:are|is|be)\s+(?:\w+\s+)?parallel\b(?!\s+(?:in|over|on|with))/i,
  runsInParallel: /\bparallel\s+compositions?\b|\b(?:process(?:es)?|threads?|programs?)\b[^.]{0,60}\bparallel\b/i,
  isAboutLogic: /\bpropositional\b|\bimplications?\b|\bdeduction\b|\bmaterial\s+conditional/i,
  isIndependent: /\bindependen(?:t|ce)\b|\bignorab|\bunconfounded/i,
  // \bowtie, \uplus and their like have many uses; what a paper has them for is in its words
  joinsTables: /\b(?:natural|equi|theta|inner|outer|semi|hash)[- ]?joins?\b|\bjoins?\b[^.]{0,50}(?:[⋈⨝]|\b(?:relations?|tables?|quer(?:y|ies)|tuples?)\b)|\b(?:relational|databases?|SQL)\b/i,
  // 𝔰𝔬(n) ≃ {A : A + Aᵀ = 0} in a paper on such
  namesAlgebras: /\bLie\s+(?:sub)?algebras?\b|\bLie\s+(?:sub)?groups?\b|\bisomorphi\w+/i,
  hasLattices: /\b(?:semi-?)?lattices?\b|\bjoins?\s+and\s+meets?\b/i,
  unitesDisjointly: /\bdisjoint\s+unions?\b|\bpairwise\s+disjoint\b|\bpartition/i,
  speaksOfDisjoint: /\bdisjoint(?:ly|ness)?\b/i,
  hasMultisets: /\bmulti-?sets?\b/i,
  rewrites: /\breduction\s+(?:relations?|steps?|rules?)\b|\brewrit|\boperational\s+semantics\b|\b(?:λ|lambda)[- ]?calculus\b/i,
  isOnto: /\bsurjecti|\bepimorphi|\bonto\b|\bquotients?\b/i,
  isAlikeInSize: /\bup\s+to\s+(?:\w+\s+){0,3}constants?\b|\bconstants?\b[^.]{0,80}≍|≍[^.]{0,80}\bconstants?\b|\bsame\s+order\b|\bcomparable\b|\basymptotic|\border[- ]of[- ]magnitude\b|[≲≳]/i,
  isAlike: /\bequivalent\s+to\b[^.]{0,60}≍|≍[^.]{0,60}\bequivalen/i,
  isLinear: /\blinear\s+(?:logic|implication|types?|functions?)\b/i,
  isInLaw: /\bin\s+(?:distribution|law)\b|\bconditional\s+(?:laws?|distributions?|densit(?:y|ies)|probabilit(?:y|ies))\b|\bsame\s+(?:law|distribution)\b/i,
  hasAdjoints: /\b(?:left|right)\s+adjoints?\b|\bmotivic\b|\bsix[-\s]functor/i,
  pushesForward: /\bpush[-‐ ]?forwards?\b|\bimage\s+measures?\b|\btransport\s+(?:maps?|plans?)\b/i,
  hasCapProducts: /\bcap[-‐ ]+products?\b/i,
  hasCoproducts: /\bcoproducts?\b|\bpush-?outs?\b|\bcategor(?:y|ies)\b/i,
  // "◁ for the ideals", of an algebra, also in other languages
  isIdeal: /[⊴◁⊲◃][^.]{0,60}(?<!\p{L})id[ée]a(?:ls?|ux|is|le|li|les)(?!\p{L})|(?<!\p{L})id[ée]a(?:ls?|ux|is|le|li|les)(?!\p{L})[^.]{0,40}[⊴◁⊲◃]/iu,
  isNormal: /\bnormal\s+(?:closed\s+|open\s+)?subgroups?\b/i,
  hasLimits: /\bas\s+[^\s.]{1,12}\s*[→⟶↓↑]|\blim\b|\blimits?\b/i,
  // "A ∼ B if A ≲ B ≲ A"
  definesTilde: /\b(?:writes?|denotes?|notation|symbol|say|means?)\b[^.]{0,40}\S\s*∼\s*\S[^.]{0,90}(?:\bconstants?\b|\bcomparable\b|[≲≤⩽≪])|∼[^.]{0,60}\b(?:up to|equality|equivalen\w+)\b[^.]{0,30}\bconstants?\b/i,
  // "f ∼ g if lim f/g = 1", and "indifference is defined by X ∼ Y"
  definesRatio: /∼\s*\S+\s*(?:,\s*)?(?:if|when|iff|means|to mean)\b[^.;]{0,30}\blim[^.;]{0,60}=\s*1(?!\.?\d)/i,
  isIndifferent: /\bindifferen(?:t|ce)\b[^.;]{0,60}∼|∼[^.;]{0,60}\bindifferen(?:t|ce)\b/i,
  // "f ≲ g if f ≤ Cg for a constant C"
  equalsUpToConstant: /≃[^.]{0,80}\b(?:up to|for some)\s+(?:(?:an?|the|some|absolute|universal|positive|numerical|multiplicative|fixed|finite|independent|implicit|two)\s+){0,3}constants?\b|\b(?:implicit|implied|hidden)\s+constants?\b[^.]{0,80}≃/i,
  // A ≃ B when A ≲ B and B ≲ A, and no 1 ≲ x ≲ y; tells nothing unless ≲ is said to be up to constants
  boundsBothWays: /≃[^.]{0,120}?([\p{L}‖|]\S{0,6}?)\s*≲\S{0,3}\s*([\p{L}‖|]\S{0,6}?)\s*(?:,|and|\s)+\s*(?:also\s+)?(?:\2\s*≲\S{0,3}\s*\1|\1\s*≳\S{0,3}\s*\2)(?![\p{L}\d])|([\p{L}‖|]\S{0,6}?)\s*≲\S{0,3}\s*([\p{L}‖|]\S{0,6}?)\s*(?:,|and|\s)+\s*(?:also\s+)?(?:\4\s*≲\S{0,3}\s*\3|\3\s*≳\S{0,3}\s*\4)(?![\p{L}\d])[^.]{0,60}≃/iu,
  boundsUpToConstant: /\b(?:writes?|denotes?|notation|symbols?|means?|say)\b[^.]{0,60}[≲≳][^.]{0,120}\bconstants?\b|[≲≳][^.]{0,50}\b(?:up to|for some)\s+(?:(?:an?|the|some|absolute|universal|positive|numerical|multiplicative|fixed|finite|independent|implicit)\s+){0,3}constants?\b|\b(?:implicit|implied|hidden)\s+constants?\b[^.]{0,80}[≲≳]|[≲≳][^.]{0,80}\b(?:implicit|implied|hidden)\s+constants?\b/i,
  hasCups: /\b(?:cup|cap)[- ]?products?\b|\bcupping\b|\bthe\s+cup\b/i,
  isAdjoint: /\badjoints?\b|\badjunctions?\b/i,
  isEquivalence: /\bequivalence\s+(?:relations?|class(?:es)?)\b|\bcongruence\b/i,
  // no "linear order in x"
  isInOrder: /(?<!\b(?:first|second|third|leading|linear|higher|lower|highest|lowest|next|zeroth|in|same)[- ])\border(?:ing|ed)?\b(?!\s+(?:of|in|to)\b)[^.]{0,25}[≺≻⪯⪰≼≽]|[≺≻⪯⪰≼≽][^.]{0,40}(?<!\b(?:first|second|third|leading|linear|higher|lower|highest|lowest|next|zeroth|in|same)[- ])\border(?:ing|ed)?\b(?!\s+(?:of|in|to)\b)/i,
  speaksOfMatrices: /\bmatri(?:x|ces)\b/i,
  isOfPosets: /\bposets?\b|\bpartially ordered\b|\blattices?\b|\bpartial orders?\b/i,
  hasMatrices: /\b(?:positive|negative)[- ](?:semi-?)?definite|\bsemi-?definite\b|\bL(?:oe|ö)wner\b/i,
  isSimilar: /\bsimilar\s+(?:triangles?|matri(?:x|ces)|operators?)\b|\b(?:matri(?:x|ces)|triangles?|operators?)\s+(?:are|is)\s+(?:unitarily\s+|orthogonally\s+)?similar\b|\bsimilarity\s+(?:transform\w*|class\w*|relation|invariant\w*)/i,
  prefers: /\bpreferences?\b|\bprefers\b|\bdispreferred\b|\bpreferred\s+(?:to|over)\b|\bprefer\b[^.]{0,30}\b(?:to|over)\b|\bchosen\b[^.]{0,40}\brejected\b/i,
  // an order of preferences
  ranks: /\bpreferences?\s+(?:relations?|orders?|orderings?|profiles?|lists?)\b|\bpreferred\s+(?:to|over)\b|\bprefer\w*\b[^.]{0,60}[≻≽⪰≺≼⪯]|[≻≽⪰≺≼⪯][^.]{0,60}\bprefer/i,
  orders: /\b(?:ancestors?|descendants?|prefix(?:es)?|predecessors?|successors?)\b|\b(?:partial(?:ly)?|total(?:ly)?|linearly|monomial|dominance|Bruhat|lexicographic\w*|pre|quasi|stochastic|causal|happens-before)[- ]?(?:order|ordering|orders|ordered|preorder)\b|\bposets?\b|\bpreced(?:es?|ed|ing)\b(?! (?:section|paragraph|discussion|argument|lemma|theorem|proof|result|equation|chapter|sentence))|\bsucceeds?\b|\bmajori[sz]/i,
  // "maximality forces that" says nothing of conditions
  forces: /\bforcing\b|\bconditions?\b[^.]{0,40}\bforc(?:es?|ed)\b|\b[pqr]\s+forces\b|⊩[^.]{0,40}\bforc(?:es?|ed)\b|\bforc(?:es?|ed)\b[^.]{0,40}⊩/i,
  hasLieDerivatives: /\bLie\s+derivatives?\b/i,
  sums: /\bdirect\s+sums?\b|\bmodules?\b|\bvector\s+(?:spaces?|bundles?)|\bsubspaces?\b|\brepresentations?\b|\bbundles?\b|\bHilbert\s+spaces?\b|\bBanach\s+spaces?\b|\bdecompos\w+\b|\b(?:abelian|homology|cohomology)\s+groups?\b|\bsummands?\b|\bdirect\s+product|\bLie\s+algebras?\b|\bcomplex(?:es)?\b/i,
  // the module of a program, a complex mill and what a network has learned to represent sum nothing
  sumsSurely: /\bdirect\s+(?:sums?|summands?)\b|\bvector\s+(?:spaces?|bundles?)|\bline\s+bundles?\b|\bsubspaces?\b|\b(?:Hilbert|Banach)\s+spaces?\b|\b(?:abelian|homology|cohomology)\s+groups?\b|\b(?:co)?homology\b|\bLie\s+algebras?\b|\b(?:left|right|free|projective|injective|simple|semisimple|graded)\s+modules?\b|\bR-modules?\b|\bsummands?\b|\birreducible\s+(?:components?|representations?|modules?)\b/i,
  // what else ⊕ is, where a paper says so: "max-plus", "the ⊕-convolution", a sum of Minkowski's
  sumsOtherwise: /\b(?:max|min)[-‐–, ]{0,2}plus\b|\btropical\b|\bdioids?\b|[-‐–]\s?convolutions?\b|\bMinkowski\s+(?:sums?|addition)\b|\bsymmetric\s+differences?\b/i,
// ⊕ in the drawing of a network adds two arrays
  adds: /\b(?:element|pixel|point|component|entry|token)[- ]?wise\s+(?:add|sum)\w*|\badditive\s+operation|\bresidual\s+connections?\b|\bwe\s+add\b/i,
  joinsEnds: /\bconcatenat\w*\b/i,
  composes: /\bcompos(?:e[ds]?|ing|itions?|ites?)\b|\bfunctors?\b|\b(?:homo|iso|auto|endo|diffeo|homeo)?morphisms?\b|\bpull-?backs?\b|\bcategor(?:y|ies)\b/i,
  maps: /\b(?:maps?|mappings?|functions?|operators?|transformations?|permutations?)\b/i,
  // "binary operation", "binary mask" and "256-bit" say nothing of the sign: what ⊕ is among bits is only named so
  xors: /\bXOR(?:s|ed|ing)?\b|\bexclusive[- ]?ors?\b|\bbit-?wise\s+(?:addition|sum)\b/i,
  // ⊕ of what a cipher makes
  enciphers: /\bciphers?\b|\b(?:cipher|plain)-?texts?\b|\b(?:en|de)crypt/i,
  flips: /\bXOR\b|\bexclusive[- ]?or\b|\bbit-?wise\b|\bbits?\b|\bmodulo\s+(?:2|two)\b|\bmod[- ]2\b|\bparity\b|\bbinary\b|\bBoolean\b/i,
  multipliesTensors: /\btensors?\b|\bKronecker\b|\bmodules?\b|\bHilbert\s+spaces?\b|\b(?:vector|line)\s+bundles?\b|\bsheaf|\bsheaves\b|\brepresentations?\b|\bproduct\s+(?:measure|space|\u03c3-algebra|state|sigma)|\bouter\s+product|\bqubits?\b|\bquantum\b|\bmeasures?\b|\bHopf\b|\bmonoidal\b|\balgebras?\b|\bspins?\b|\bangular\s+moment(?:um|a)\b|\b(?:core|phonon)[- ](?:excit\w+|coupl\w+)/i,
  partitions: /\bpartitions?\s+(?:\S+\s+)?of\b|\bYoung\s+(?:diagrams?|tableaux?)\b/i,
  partitionsOfNumbers: /\binteger\s+partitions?\b|\bpartitions?\s+of\s+(?:an?\s+|the\s+)?(?:positive\s+|natural\s+)?(?:integers?|numbers?)\b|\bYoung\s+(?:diagrams?|tableaux?)\b/i,
  derives: /\bsequents?\b|\b(?:un)?provab\w+|\bderivab\w+|\bentail\w*|\btyp(?:ing|eable)\b|\bjudge?ments?\b|\binference\s+rules?\b|\blogics?\b|\bproof\s+(?:systems?|theor\w+|calcul\w+)|\baxioms?\b|\bprovers?\b|[⊨⊬]/i,
  divides: /\b(?:divides|divisib\w+|divisors?|coprime)\b/i,
  hasProductsOfGraphs: /\bCartesian\s+products?\b/i,
  changesMeasure: /\bequivalent\s+(?:\w+\s+){0,2}measures?\b|\bmeasures?\s+(?:is|are)\s+equivalent\b|\bGirsanov\b|\bRadon\s*[-‐–]\s*Nikod|\bchange\s+of\s+(?:probability\s+)?measure|\bnew\s+probability\s+measure\b/i,
  isOnGraphs: /\b(?:sub|hyper|di|multi)graphs?\b|\b(?:complete|simple|undirected|directed|connected|planar|bipartite|finite|random|regular)\s+graphs?\b|\bgraphs?\s+(?:with|on)\s+\S+\s+(?:vertices|nodes)\b|\b(?:[Ll]et|two)\b[^.]{0,40}\bgraphs\b/,
  // what is alike in form there, and never near
  isOnStructures: /\b(?:isomorph|homeomorph|diffeomorph|homotop|(?:co)?homolog(?:y|ies|ical)\b|functor)|\b(?:normal|abelian|finite|free|quotient|symmetric|cyclic|dihedral|fundamental|Galois|Lie|profinite|nilpotent)\s+(?:sub)?groups?\b|\bchain\s+complex(?:es)?\b|\b(?:manifolds|algebras|sheaf|sheaves)\b|\b(?:vector|topological|metric)\s+spaces?\b/i,
  hasRandomGraphs: /\brandom\s+(?:\w+\s+)?(?:hyper|di)?graphs?\b/i,
  hasWaves: /d[’'´ʼ]\s?Alembert|\bwave\s+(?:operator|equation)|\bbox\s+operator/i,
  isModal: /\bmodal\s+(?:logics?|operators?|formulas?|axioms?|depth|\S*\s?calculus)|\bmodalit(?:y|ies)\b|\bprovability\b|\bKripke\s+(?:frames?|models?)/i,
  hasMeans: /\baverag\w*|\bmeans?\b(?!\s+that)/i,
  hasCurls: /\b(?:cross|vector)[- ]products?\b|\bcurls?\b|\btorques?\b|\bangular (?:momentum|momenta|velocit)|\bLorentz force|\bvorticit|\brot(?:ation|ating)\b|\bmagnetic field|\bMaxwell\b|\bnormal vector/i,
  hasVectors: /\bvector(?:s|ial|ed)?\b|\bvelocit|\bmomentum\b|\bmomenta\b|\bdisplacement|\bdirections?\b/i,
};
/** "If F ≲ G and G ≲ F, we write F ∼ G": of two sizes, and nothing is drawn. */
const SIDE = String.raw`(?<![^\s(,;:])(\S{1,14}?)`;
const BEYOND = String.raw`(?![\p{L}\d^_{(′])`;
const BOTH_WAYS = new RegExp(String.raw`${SIDE} ?[≲≪⪅] ?(\S{1,14}?),? (?:and|as well as) (?:also )?(?:\2 ?[≲≪⪅] ?\1|\1 ?[≳≫⪆] ?\2)${BEYOND}|${SIDE} ?[≲≪⪅] ?\S{1,14} ?[≲≪⪅] ?\3${BEYOND}|[≲≪⪅],? and [≳≫⪆]|[≲≪⪅][^.;]{1,40}\b(?:conversely|vice versa)\b`, 'gu');
/** 10⁻¹ ≲ |q| ≲ 10 is a range: what is named twice is a letter, and all of its side. */
const isNamedTwice = ([, one, , other]) => [one, other].every((side) => side === undefined || /\p{L}/u.test(side));
const definesByTwoBounds = (text) => text.includes('∼') && [...text.replace(/\s+/g, ' ').matchAll(BOTH_WAYS)].filter(isNamedTwice).some(({ 0: it, index, input }) => input.slice(Math.max(index - 90, 0), index).split(/[.;] /).at(-1).includes('∼') || input.slice(index + it.length, index + it.length + 90).split(/[.;] /)[0].includes('∼'));
/** @param {string[]} texts what stands in the paper, block by block; `nears`: the words beside its ∼; `hasOwnTilde`: whether it writes X/∼ or [x]_∼; `joined`: see joinedWithOthers(); `isForeign`: whether it is in another language than English */
function reasonsIn(texts, nears = [], hasOwnTilde = false, isOfChance = false, joined = new Set(), isForeign = false) {
  const known = {};
  const says = (name) => (known[name] ??= texts.some((t) => REASONS[name].test(t)) || (isForeign && texts.some((t) => speaksOf(name, t))));
  says.agreed = agreedOn(nears, isForeign);
  says.isForeign = isForeign;
  says.hasOwnTilde = hasOwnTilde;
  says.isOfChance = isOfChance;
  says.joined = joined;
  // what ⊕ is where it sums no spaces
  says.isXor = () => says('xors');
  says.isAnotherSum = () => says('sumsOtherwise') || says('xors') || says('enciphers');
  let order;
  says.ofOrder = (sign) => (order === undefined ? (order = orderDefinedIn(texts)) : order)?.[sign];
  return says;
}

/** What stands on both sides of the sign at `i`, up to a comma, a relation or the bracket around it. */
function sidesOf(kids, i) {
  const isEnd = (k) => k.type === 'mspace' || (k.type === 'mtext' && /\p{L}{2}|,/u.test(k.text)) || isSign(k, ',;:∶|∣=<>≤≥≠∼≃≈≅≡→⇒⇔∈');
  // \texttt{AS} right beside the sign is a name
  const isName = (k) => k.type === 'mtext' && /^\p{Lu}[\p{L}\p{N}-]*$/u.test(k.text);
  return [-1, 1].map((step) => {
    const part = [];
    let [depth, isInBars] = [0, false];
    for (let k = i + step; kids[k] && part.length < WIDEST; k += step) {
      const sign = stem(kids[k])?.type === 'mo' ? stem(kids[k]).text : '';
      if (/^[([{⟨]$/.test(sign)) depth += step; else if (/^[)\]}⟩]$/.test(sign)) depth -= step;
      // |T − T_c|^{−ν} right beside the sign is held by its bars
      const isBar = /^[|∣]$/.test(sign) && (isInBars || !part.length);
      if (depth < 0 || (!depth && !isInBars && !isBar && isEnd(kids[k]) && !(!part.length && isName(kids[k])))) break;
      if (isBar) isInBars = !isInBars;
      if (step < 0) part.unshift(kids[k]); else part.push(kids[k]);
    }
    return part;
  });
}
/** The same of a row with thousands of these signs: a few places tell enough. */
const BESIDE = 16;
const sidesBeside = (kids, i) => { const from = Math.max(0, i - BESIDE); return sidesOf(kids.slice(from, i + BESIDE), i - from); };
/** 5, 10⁻³ eV and 0.3 G: an amount begins with its number. */
const isAmount = (part) => { const [first] = part.filter((k) => !isSign(k, '−-+±(')); return stem(first)?.type === 'mn' && (part.length < 2 || /\.|^10$|\d\d/.test(stem(first).text) || !part.some((k) => stem(k)?.type === 'mi' && !stem(k).upright)); };
/** ‖L‖ ≲ 1 and ≳ 1/2: up to a constant, and no amount of something. */
const isBound = (part) => /^(?:1|\d\/\d)[.,]?$/.test(part.map((k) => (k.type === 'mfrac' ? `${wordsIn(k.top)}/${wordsIn(k.bottom)}` : wordsIn(k))).join(''));
const isReckoned = (part) => part.some((k) => holds(k, (y) => /^(log|ln|exp)$/.test(y.text || '') || y.type === 'msqrt' || y.type === 'mfrac' || (!!highOf(y) && !highOf(y).mark && highOf(y).type !== 'mo')));
/** 2^{−j}, and not 10^{−3}. */
const isPowerOfLetters = (k) => k?.type === 'msup' && k.base?.type === 'mn' && holds(k.script, (y) => y.type === 'mi');
/** q^{−L}, and neither π_μ^P nor f^{(1)} or f^*: those are names. */
const isPower = (k) => k?.type === 'msup' && !k.script.mark && k.script.type !== 'mo' && !isSign(k.script.kids?.[0], '(');
const isCapital = (k) => /^\p{Lu}$/u.test(plain(k));

/** What the words beside a ∼ say of it, or null. */
function meantBy(near, isForeign) {
  if (isForeign) for (const [name, word] of [['isDistributed', 'is distributed as'], ['isAsymptoticallyEquivalent', 'is asymptotically equivalent to'], ['isEquivalence', 'is equivalent to']]) if (speaksOf(name, near)) return word;
  // "similar results are known for G ∼ G_{n,p}" says nothing of the sign
  if (/\bsimilarity\b|\bsimilar\s*(?:to\b|if\b|when\b|[,.;)]|$)|\b(?:is|are|be|being|mutually|geometrically)\s+(?:\w+\s+)?similar\b|\bsimilar\s+(?:triangles?|matri\w+|figures?|shapes?|objects?|elements?|points?)/i.test(near)) return 'is similar to';
  // "la distribution des entiers" of a French paper says nothing of the sign
  if (!isForeign && /\b(?:distribut(?!iv)\w*|drawn|sampled?|samples|i\.?\s?i\.?\s?d|prior|posterior|random(?:ly)?)\b/i.test(near)) return 'is distributed as';
  if (/\basymptotic\w*\s+equivalen/i.test(near)) return 'is asymptotically equivalent to';
  if (/\bequivalence\s+(?:relation|class)|\b(?:are|is)\s+(?:\w+\s+)?equivalent\b|\bsame\s+(?:block|class|component|cluster|orbit|coset|part)\b/i.test(near)) return 'is equivalent to';
  if (/\bconjugate\b/i.test(near)) return 'is conjugate to';
  return /\bscal(?:es?|ing)\b|\b(?:grows?|decays?|behaves?|goes)\s+(?:as|like)\b|\bof (?:the )?order\b/i.test(near) ? 'scales as' : null;
}
/** What all the words beside the ∼ of a paper agree on, or null. `nears`: those beside each formula that has one. */
function agreedOn(nears, isForeign) {
  const said = new Set(nears.map((near) => meantBy(near, isForeign)).filter(Boolean));
  return said.size === 1 ? [...said][0] : null;
}
const wordsIn = (x) => (x ? (x.text || '') + partsOf(x).map(wordsIn).join('') : '');
/** i ∼ j, (x, 1) ∼ (y, 2) and x₁x₂ ∼ x₂x₁ are of one kind; r ∼ R_H and A_n ∼ c n² are not. */
function areOfOneKind(before, after) {
  const names = (part) => part.map(stem).filter((k) => k?.type === 'mi').map((k) => k.text.normalize('NFKC'));
  const [one, other] = [before, after].map(names);
  if (!one.length || !other.length || isReckoned([...before, ...after].filter((k) => !/^−?1$/.test(wordsIn(highOf(k)))))) return false;
  if ([before, after].every((part) => /^[([]$/.test(part[0]?.text || ''))) return true;
  if (one.length === 1 && other.length === 1) return [/^\p{Ll}$/u, /^\p{Lu}$/u].some((is) => is.test(one[0]) && is.test(other[0])) && /^[α-ω]$/.test(one[0]) === /^[α-ω]$/.test(other[0]) && !!lowOf(before[0]) === !!lowOf(after[0]);
  return one[0] === other[0] || (one.length > 1 && other.length > 1 && [...one, ...other].every((c) => /^\p{Ll}$/u.test(c)) && !lowOf(before[0]) && !lowOf(after[0]));
}
/** p(x | y), χ² and Σ w 𝒩(μ, 1) are laws by their own look. */
const isLaw = (part) => part.some((k) => holds(k, (y) => y.said === 'given' || y.text === '𝒩' || (stem(y)?.text === 'χ' && highOf(y)?.text === '2')));
const FUNCTION = /^(?:arc)?(?:exp|log|ln|lg|sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|sech|erfc?|erfi|sgn|sign|poly|polylog|max|min|sup|inf|dim|deg|rank|tr|Tr|det|vol|Li|Ai|Bi|Ei|Re|Im|id|Id|diam|dist|ord|gcd|lcm|card|area|length)$/;
const GROUP = /^(?:P?[GS]L|P?S?[OU]|Sp|Aut|Out|Sym|Spin|Hom|End|Iso|Ext|Tor|Gal|Pic|Mat|Diff|Map|Span|Spec|Ker|Coker|Alt|Stab|[iI]d)$/i;
/** The name in front of (…) where that is all of `part`: Ber(p), t_ν(μ, σ²), WN(μ, Σ); null where there is none, or a function. */
function nameWithArguments(part) {
  const at = part.findIndex((k) => isSign(stem(k), '([') || k.type === 'mo');
  if (at < 1 || !/^[([]$/.test(part[at].text || '') || !/^[)\]]$/.test(stem(part.at(-1))?.text || '')) return null;
  // σt_ν(0, Σ): a law and its scale
  const isScaled = at === 2 && isLetterLike(part[0]) && /^[σςτλcs]$/.test(plain(part[0])) && /^[tχ]$/.test(plain(part[1])) && !!lowOf(part[1]);
  const names = part.slice(isScaled ? 1 : 0, at);
  if (!names.every((k) => /^m(i|text)$/.test(stem(k)?.type || ''))) return null;
  // xρ(u) is a product, and no name of two letters
  if (names.length > 1 && names.every((k) => [...plain(k)].length === 1) && (/^\p{Ll}$/u.test(plain(names[0])) || names.some((k) => /\p{Script=Greek}/u.test(plain(k))))) return null;
  let depth = 0;
  const isWhole = part.slice(at).every((k, n, list) => { const t = stem(k)?.text || ''; if (/^[([]$/.test(t)) depth++; else if (/^[)\]]$/.test(t)) depth--; return depth > 0 || n === list.length - 1; });
  const name = names.map(plain).join('');
  const hasComma = part.slice(at).some((k) => isSign(k, ',;'));
  return isWhole && !FUNCTION.test(name) && (!GROUP.test(name) || (name === 'U' && hasComma)) && name !== 'O' && name !== 'o' ? { name, hasComma, hasIndex: !!lowOf(names.at(-1)) } : null;
}
/** Whether that is a law where chance is spoken of: a word such as Ber, or a capital or a t_ν with two arguments. */
const isNamedWithArguments = (part) => { const it = nameWithArguments(part); return !!it && (/^\p{L}{2,}$/u.test(it.name) || (it.hasComma && (/^\p{Lu}$/u.test(it.name) || (/^[tχ]$/.test(it.name) && it.hasIndex)))); };
/** Whether the names in `part` are those of laws: P, μ₀, q(θ), U[0, 1], TW₁ and exp(λ), not g(x − 1) and exp(−t). */
function namesLaw(before, after) {
  const [first, ...more] = after;
  const name = plain(first);
  // (0, Σ): a mean and a variance
  if (first?.text === '(' && /^[0𝟎]$/u.test(more[0]?.text || '') && more[1]?.text === ',') return true;
  if (!first || before.some((k) => isSign(k, '∘')) || GROUP.test(name) || more.some((k) => holds(k, (y) => /^[−+-]$/.test(y.text || '')))) return false;
  // ρ_m ∼ g_m are two sequences
  if (lowOf(first) && before.length === 1 && wordsIn(lowOf(first)) === wordsIn(lowOf(before[0]))) return false;
  return !highOf(first) && (/^([PQFGUμνπρqp]|exp|\p{L}{2,})$/u.test(name) || /[\u{1d49c}-\u{1d4b5}ℬℰℱℋℐℒℳℛ]/u.test(stem(first)?.text || '')) && (!more.length || (/^[([]$/.test(more[0].text || '') && !more.some((k, n) => n < more.length - 1 && /^[)\]]$/.test(stem(k)?.text || '') && isSign(more[n + 1], '#♯'))));
}
/** v ∼ u, x_i ∼ x_j, P_a ∼ P_b, R^f ∼ R^g: two of one kind, of which neither is the law of the other or scales as it. The p and f of x ∼ p may be laws. */
function areTwoPoints(before, after) {
  if (before.length !== 1 || after.length !== 1 || stem(before[0])?.type !== 'mi' || stem(after[0])?.type !== 'mi') return false;
  const [one, other] = [plain(before[0]), plain(after[0])];
  return one === other || (!highOf(before[0]) && !highOf(after[0]) && /^[a-z]$/.test(one) && /^[a-z]$/.test(other) && (!/^[fgpq]$/.test(other) || /^[fgpq]$/.test(one)));
}
/** ℤ_n, A ⊗ B and {a, b} have no size that something scales as. */
const isOfObjects = (part) => part.some((k) => isSign(k, '⊗⊕⋊⋉∪∩⊔⊎{}') || /^[ℝℂℚℤℍ𝔽𝕂]$/u.test(stem(k)?.text || ''));
/** 𝔤 and 𝔰𝔬(n): algebras by their letters. */
const isOfAlgebras = (part) => part.some((k) => holds(k, (y) => /^[\u{1d51e}-\u{1d537}]+$/u.test(y.text || '')));
/** What stands on both sides of the sign at `i`; of A ∪ … ∪ B the one that is no dots. */
const besideDots = (kids, i) => { const both = [kids[i - 1], kids[i + 1]]; const named = both.filter((k) => !/^[….⋯]+$/.test(k?.text || '')); return named.length ? named : both; };
/** S ∪ {P}, S ∪ T and A ∪ ∅: sets by the look of one side. In a paper with cup products all others are of classes. */
const isOfSets = (kids, i) => [kids[i - 1], kids[i + 1]].some((y) => isSign(y, '{}∅,;=⊂⊆') || y?.text === '∅' || (y?.fenced && isSign(y.kids[0], '{'))) || besideDots(kids, i).every(isCapital);
const isLetterLike = (x) => stem(x)?.type === 'mi' && /^\p{L}$/u.test(plain(x));
/** The letters a part names, those in its brackets and indices too. */
const lettersIn = (part) => { const found = new Set(); part.forEach((k) => holds(k, (y) => { if (y.type === 'mi' && /^\p{L}$/u.test(plain(y)) && !/^[eπ]$/.test(plain(y))) found.add(plain(y)); return false; })); return found; };
/** The same in their own face: the 𝒫 of X_𝒫 is no 𝑷. */
const signsOfLetters = (part) => { const found = new Set(); part.forEach((k) => holds(k, (y) => { if (y.type === 'mi') found.add(y.text); return false; })); return found; };
/** The factors of a product, of what stands above and below its lines too, or null where it is a sum or something else. */
function factorsOf(part) {
  const found = [];
  let depth = 0;
  let done = -1;
  for (const [i, k] of part.entries()) {
    if (i <= done) continue;
    // |T − T_c|^{−ν} and (1 − x)²
    if (!depth && isSign(k, '(|∣[')) {
      const end = part.findIndex((y, n) => n > i && /^[)|∣\]]$/.test(stem(y)?.text || ''));
      if (end > 0 && highOf(part[end])) { done = end; found.push({ x: part[end], isPower: true }); continue; }
    }
    // (2 − α)
    if (!depth && isSign(k, '([') && !/^(log|ln|exp)$/.test(plain(part[i - 1]))) {
      let [end, open] = [i, 0];
      while (end < part.length) { const t = stem(part[end])?.text || ''; if (/^[([]$/.test(t)) open++; else if (/^[)\]]$/.test(t) && --open === 0) break; end++; }
      const inner = part.slice(i + 1, end);
      if (end < part.length && inner.some((y) => isSign(y, '+−')) && !inner.some((y) => isSign(y, ',;'))) { done = end; found.push({ x: { type: 'mrow', kids: inner }, isPower: false }); continue; }
    }
    // what stands in exp(…) and log(…) belongs to it
    if (depth || (isSign(k, '([') && /^(log|ln|exp)$/.test(plain(part[i - 1])))) { const t = stem(k)?.text || ''; depth += /^[([]$/.test(t) ? 1 : /^[)\]]$/.test(t) ? -1 : 0; continue; }
    if (isSign(k, '()[]·⋅/×|∣') || k.type === 'mspace') continue;
    const inner = k.type === 'mfrac' ? [k.top, k.bottom] : k.type === 'msqrt' || k.type === 'mroot' ? [k.base] : k.type === 'mrow' ? k.kids : null;
    if (inner) { const more = factorsOf(inner.filter(Boolean)); if (!more) return null; found.push(...more.map((x) => (/^m(sqrt|root)$/.test(k.type) ? { ...x, isPower: true } : x))); continue; }
    if (k.type === 'mo') return null;
    // Vol(Ω) is a number of its own
    if (k.type === 'mi' && /^\p{L}{2,}$/u.test(plain(k)) && !/^(log|ln|exp)$/.test(plain(k)) && isSign(part[i + 1], '(')) { const end = part.findIndex((y, n) => n > i && /^\)$/.test(stem(y)?.text || '')); if (end > 0) { done = end; found.push({ x: { type: 'mrow', kids: part.slice(i, end + 1) }, isPower: false, isValue: true }); continue; } }
    found.push({ x: k, isPower: !!highOf(k) || /^(log|ln|exp)$/.test(plain(k)) });
  }
  return found;
}
/** (2/π) e^{−ρ}: a factor that is no power of ten and not one. It is no scale but the value itself. */
const isConstant = ({ x, isPower }) => (stem(x)?.type === 'mn' ? !/^[01]$/.test(stem(x).text) && !(isPower && (stem(x).text === '10' || holds(highOf(x) || {}, (y) => y.type === 'mi'))) : stem(x)?.text === 'π');
/** Where the brackets behind a name begin, M(X) and MAR(X); −1 where there are none. */
const openingIn = (part) => part.findIndex((k) => isSign(k, '(['));
const isClosedOnce = (list) => { let depth = 0; return list.every((k, n) => { const t = stem(k)?.text || ''; if (/^[([]$/.test(t)) depth++; else if (/^[)\]]$/.test(t)) depth--; return depth > 0 || n === list.length - 1; }); };
/** M(X) and a_n, and not c²/r³. */
const isFunction = (part) => (part.length === 1 ? !!lowOf(part[0]) : openingIn(part) > 0 && part.slice(0, openingIn(part)).every((k) => stem(k)?.type === 'mi') && /^[)\]]$/.test(stem(part.at(-1))?.text || '') && isClosedOnce(part.slice(openingIn(part))));
/** What such a side depends on: X, n; of v_rel nothing. */
const argumentsOf = (part) => lettersIn(part.length === 1 ? [lowOf(part[0])].filter(Boolean) : part.slice(openingIn(part)));
/** What a side is to one before it: 'scale' for ε^{−2}, t^{−d/2} and L²/D; 'value' for (2/π) z and, behind M(X), for γ X log X; null for the rest. */
function kindOfValue(before, after) {
  if (nameWithArguments(after)) return null;
  const isBig = /^[Oo𝒪Θ]$/u.test(plain(after[0])) && after[1]?.text === '(';
  const factors = factorsOf(isBig ? after.slice(1) : after);
  if (!factors?.length) return null;
  if (factors.some((f) => isConstant(f) || (f.isValue && factors.length > 1))) return isBig ? 'scale' : 'value';
  // ∑ g(d) ∼ A X log X and a side with an integral have no scale
  if (after.some((k) => k.text === '∇') || [...before, ...after].some((k) => holds(k, (y) => /^[∑∏∫-∳]$/.test(y.text || '')))) return null;
  const names = argumentsOf(before);
  // in M(X) and a_n all but X and n stay as they are
  if (isFunction(before) && !isBig && factors.length > 1 && factors.some(({ x, isPower }) => !isPower && !highOf(x) && (x.type === 'mrow' ? ![...lettersIn([x])].some((c) => names.has(c)) : isLetterLike(x) && !names.has(plain(x)))) && factors.some(({ x }) => [...lettersIn([x])].some((c) => names.has(c)))) return 'value';
  return factors.some((f) => f.isPower) || after.some((k) => k.type === 'mfrac') ? 'scale' : null;
}
/** p(· | s) and π(a | s): one bar in the brackets behind a name. */
/** The bar of ⟨a_i | 1 ≤ i < j⟩ and {p | p < n}: the first one in its brackets, with a relation behind it, says of what. */
const isBarOfSet = (kids, i) => {
  let depth = 0;
  let k = i - 1;
  for (; k >= 0 && i - k < WIDEST; k--) {
    if (isSign(kids[k], ')]}⟩')) depth++;
    else if (isSign(kids[k], '([{⟨') && --depth < 0) break;
    else if (!depth && isSign(kids[k], '|∣:∶')) return false;
  }
  if (depth >= 0) return false;
  if (kids[k].text === '⟨') return true;
  for (let n = i + 1; kids[k].text === '{' && n < kids.length && n - i < WIDEST && !isSign(kids[n], '|∣}'); n++) if (isSign(kids[n], '=<>≤≥⩽⩾∈≠,')) return true;
  return false;
};
const isDensity = (part) => !!nameWithArguments(part) && part.filter((k) => isSign(stem(k), '|∣')).length === 1;
/** What stands above a brace with words below it, for that and its brace. */
function withoutBrace(part) {
  let [x] = part;
  if (part.length !== 1) return part;
  let isBraced = false;
  while (/^m(under|over)$/.test(x?.type || '')) { if (/^[⏟⏞⎴⎵⏜⏝]$/.test(x.script?.text || '')) isBraced = true; x = x.base; }
  return !isBraced || !x ? part : x.type === 'mrow' ? x.kids : [x];
}
/** Whether ∼ has nothing before it, (∼p) and a | ∼π: the bar of |x| ∼ 2 ends what is. */
function relatesNothing(kids, i) {
  const last = kids[i - 1];
  if (isSign(last, '=,([{∪∩∧∨')) return true;
  if (!isSign(last, '|∣')) return false;
  // \mid closes none: a ∣ b ∣ ∼π
  if (last.role === 'rel') return true;
  const before = kids.slice(Math.max(0, i - WIDEST), i);
  return before.filter((k) => isSign(k, '|∣')).length % 2 === 1 || before.some((k) => isSign(k, '≔⩴'));
}
const kidsIn = (x) => (!x ? [] : x.type === 'mrow' ? x.kids : [x]);
/** Re, Pe and the other numbers of flows, which nothing is drawn from. */
const isPureNumber = (x) => /^(?:Re|Pe|Pr|Ra|Nu|Ma|We|Sc|Gr|Ca|Bi|St|Fr|Ro|Ek|Da|Kn|De|Wi|Bo|Oh|Le|Sh)$/.test(plain(x));
const isUnit = (x) => (x?.type === 'mtext' || (x?.type === 'mi' && x.upright && !x.operator)) && /^\s*[a-zA-Zµμ°ÅΩ]{1,6}\s*$/u.test(x.text);
/** 5, 10³ s and 3 × 10⁴ km s⁻¹: a number, which may have a power of ten and a unit; `isMeasured` where it has one of them. */
function sizeAt(part) {
  const own = part.filter((k) => k.type !== 'mspace' && !isSign(k, '.'));
  if (stem(own[0])?.type !== 'mn' || !own.every((k) => stem(k)?.type === 'mn' || isUnit(stem(k)) || isSign(k, '×·⋅/−-'))) return null;
  return { isMeasured: own.some((k) => (k.type === 'msup' && k.base.type === 'mn') || isUnit(stem(k))) };
}
/** Re ∼ Pe ∼ 1: whether the ∼ at `i` is one of several up to a number. They say the same thing all along. */
function isInChain(kids, i) {
  const isEnd = (k) => k.type === 'mtext' || (k.type === 'mspace' && kids.length > WIDEST) || isSign(k, ',;=<>≤≥≪≫→⇒');
  let [from, to] = [i, i];
  while (to < kids.length - 1 && to - i < WIDEST && !isEnd(kids[to + 1])) to++;
  // the end tells most rows apart, and a long one asks this for each of its signs
  let end = to;
  while (end > i && (kids[end].type === 'mspace' || isSign(kids[end], '.'))) end--;
  if (stem(kids[end])?.type !== 'mn' && !isUnit(stem(kids[end]))) return false;
  while (from > 0 && i - from < WIDEST && !isEnd(kids[from - 1])) from--;
  const row = kids.slice(from, to + 1);
  // the first of q(z ∼ 1) ∼ 0.3 stands in brackets by itself
  let depth = 0;
  const depths = row.map((k) => (isSign(k, ')]}⟩') ? --depth : isSign(k, '([{⟨') ? depth++ : depth));
  const at = row.flatMap((k, n) => (unstruck(k) === '∼' && depths[n] === depths[i - from] ? [n] : []));
  if (at.length < 2 || !at[0]) return false;
  const size = sizeAt(row.slice(at.at(-1) + 1));
  return size && row.slice(0, at[0]).some((k) => holds(k, (y) => y.type === 'mi')) ? size : false;
}
/** t ∼ L/v ∼ 10³ s: whether a row has such an estimate. */
const estimates = (kids) => kids.some((k, i) => unstruck(k) === '∼' && isInChain(kids, i).isMeasured);
/** ∼ with nothing before it: before a letter it would be heard as the mark above that one, "tilde R". */
const loneTilde = (kids, i) => (kids[i + 1] && !isSign(kids[i + 1], ')],;|') ? 'tilde sign' : 'tilde');

/** r ⊥ u: independent where the words beside it say so. In a paper that has both, K H₁ ⊥ K′ H₁ is of spaces, and of two letters nobody knows. */
function wordOfPerp(kids, i, says, near) {
  const beside = [kids[i - 1], kids[i + 1]];
  const [isOrthogonal, isIndependent] = [says('isOrthogonal'), says('isIndependent')];
  // U ⊥ (G, H, V): some of them at once
  const areSeveral = isSign(beside[1], '(') && isLetterLike(kids[i + 2]) && isSign(kids[i + 3], ',');
  const areLetters = beside.every(isLetterLike) || (areSeveral && isLetterLike(beside[0]));
  if (isIndependent && areSeveral && isLetterLike(beside[0]) && !/\borthogonal|\bperpendicular/i.test(near)) return 'is independent of';
  // μ ⊥ ν is singular
  const areMeasures = beside.every((y) => /^[μνλπρσ]$/.test(plain(y)));
  // no farther than such a statement reaches: a row may be as long as a paper
  const hasBar = kids.slice(Math.max(0, i - WIDEST), i + WIDEST).some((y) => isSign(y, '|∣'));
  if (/\borthogonal|\bperpendicular/i.test(near) && isOrthogonal) return 'is perpendicular to';
  // "the independent height" is another thing
  if (/(?<!\blinearly\s+)\bindependen(?:t\s+of|ce)\b|\b(?:is|are|be|being|mutually|conditionally|statistically|pairwise|jointly)\s+independent\b/i.test(near) && areLetters && !areMeasures) return 'is independent of';
  if (isOrthogonal) return !isIndependent || !areLetters || (!hasBar && sidesBeside(kids, i).some((part) => part.filter((y) => !isSign(y, '.,;')).length > 1)) ? 'is perpendicular to' : hasBar && beside.every(isCapital) ? 'is independent of' : 'perpendicular sign';
  return isIndependent && (beside.every(isCapital) || hasBar) && !areMeasures ? 'is independent of' : 'perpendicular sign';
}

/** The words of ∼, which `said` is undecided about. */
function wordOfTilde(kids, i, says, near) {
  const [before, after] = sidesOf(kids, i).map(withoutBrace);
  // a law may end the sentence
  const law = after.length > 1 && isSign(after.at(-1), '.') ? after.slice(0, -1) : after;
  // ℚ ∼ ℙ: two measures with the same null sets, neither drawn from the other
  if (before.length === 1 && law.length === 1 && [before[0], law[0]].every((k) => /^[ℙℚ]$/.test(stem(k)?.text || ''))) return says('changesMeasure') ? 'is equivalent to' : 'tilde sign';
  // Y, Ψ &∼ N(μ, σ²): what is before it stands in the cell before
  if (!before.length && after.length && kids[i].isBehind && !says.hasOwnTilde && (isLaw(law) || isDensity(law) || (says.isOfChance && isNamedWithArguments(law)))) return 'is distributed as';
  if (!before.length || !after.length) return before.length || after.length || kids[i].isBehind ? 'tilde sign' : 'tilde';
  if (isLaw(law) || isDensity(law)) return 'is distributed as';
  // b ∼ ∏_i N(0, 1), and ∏_i p_i where the paper speaks of chance: a law for each of its entries; n! ∼ ∏ k is a number
  const each = /^[∏⨂]$/.test(stem(law[0])?.text || '') && before.length === 1 && !says.hasOwnTilde ? law.slice(1) : [];
  if (isNamedWithArguments(each) || (says.isOfChance && /^[PQpqμνπρℙℚ]$/.test(stem(each[0])?.text?.normalize('NFKC') || '') && (each.length === 1 ? !!lowOf(each[0]) : isSign(each[1], '(') && isSign(each.at(-1), ')')))) return 'is distributed as';
  if ([...before, ...after].some((k) => isSign(k, '△▵▲∆'))) return 'is similar to';
  // Z ∼ CE(Z) of a paper on choices
  if (says('isIndifferent') && (areOfOneKind(before, after) || (before.length === 1 && isCapital(before[0]) && argumentsOf(law).has(plain(before[0]))))) return 'is indifferent to';
  if (says('definesRatio') && !isOfObjects(before) && !isOfObjects(after)) return 'is asymptotically equal to';
  // "the equivalence relation that F ∼ G if and only if"
  if (/\bequivalence\s+relation\b[^.;]{0,30}$/i.test(near.trim().split(/\s+if\b/)[0]) && areOfOneKind(before, after)) return 'is equivalent to';
  // meaning.js left it open: the paper speaks of chance, and what follows may be a law
  const mayBeLaw = /or similar/.test(kids[i].said || '');
  if ((mayBeLaw || says.isOfChance) && !says.hasOwnTilde && isNamedWithArguments(law)) return 'is distributed as';
  if (mayBeLaw && !says.hasOwnTilde && !areTwoPoints(before, after) && !(law.length === 1 && isPureNumber(law[0])) && namesLaw(before, after)) return 'is distributed as';
  /** Whether the two sides bear that word: nobody draws from n^{−2}, and nothing scales as a number. */
  const fits = (word) => (word === 'is distributed as' ? !isReckoned(after) && !areTwoPoints(before, after) : /^is (?:equivalent|conjugate) to$/.test(word) ? areOfOneKind(before, after) : word === 'is similar to' ? !isReckoned(after) : word === 'scales as' ? !isOfObjects(before) && !isOfObjects(after) && !areTwoPoints(before, after) && !nameWithArguments(after) && kindOfValue(before, after) !== 'value' && after.some((k) => holds(k, (y) => y.type === 'mi')) : true);
  // G ∼ G_{n,p}
  if (says('hasRandomGraphs') && !says.hasOwnTilde && before.length === 1 && law.length === 1 && isCapital(law[0]) && wordsIn(lowOf(law[0])).includes(',') && !lowOf(before[0])) return 'is distributed as';
  // "a sampled graph G ∼ L_r^k"
  if (!says.hasOwnTilde && before.length === 1 && law.length === 1 && isCapital(before[0]) && isCapital(law[0]) && /\b(?:sampled|drawn|random)\s+\p{L}{3,}/iu.test(near)) return 'is distributed as';
  // "a random variable X such that X ∼ f": f is its density
  if (!says.hasOwnTilde && before.length === 1 && isCapital(before[0]) && !isPower(before[0]) && !isCapital(law[0]) && stem(law[0])?.type === 'mi' && !isPower(law[0]) && (law.length === 1 || isSign(law[1], '(')) && (says.densities?.has(stem(law[0]).text) || /\brandom\s+(?:variables?|vectors?|elements?)\b/i.test(near)) && !/\basymptotic|\btail/i.test(near)) return 'is distributed as';
  // X_{t+1} ∼ ρP: the law after one step
  if (!says.hasOwnTilde && before.length === 1 && isCapital(before[0]) && !isPower(before[0]) && law.length === 2 && isCapital(law[1]) && !highOf(law[0]) && says.laws?.has(stem(law[0])?.text)) return 'is distributed as';
  // X ∼ ℙ_θ; ℙ¹ and ℙ^n are spaces
  if (says.isOfChance && !says.hasOwnTilde && law.length === 1 && stem(law[0])?.text === 'ℙ' && (lowOf(law[0]) || !highOf(law[0]))) return 'is distributed as';
  // set x ∼ π (or arg max): it is drawn, or the likeliest is taken
  if (/\bor\s+(?:by\s+|the\s+)?arg\s?max\b/i.test(near)) return 'is distributed as';
  // X ∼ λX: a thing and its multiple are taken for one, nothing scales
  if (after.length > before.length && before.every((k, n) => wordsIn(k) === wordsIn(after[after.length - before.length + n]))) return /\b(?:equivalen|identif)/i.test(near) ? 'is equivalent to' : 'tilde sign';
  const meant = meantBy(near, says.isForeign);
  if (meant && fits(meant)) return meant;
  // a relation of the paper's own, by which it makes X/∼
  if (says.hasOwnTilde) return says('isEquivalence') && areOfOneKind(before, after) ? 'is equivalent to' : 'tilde sign';
  const kind = after.some((k) => isSign(k, ',')) || areOfOneKind(before, after) || isOfObjects(before) || isOfObjects(after) || areTwoPoints(before, after) ? null : kindOfValue(before, after);
  if (kind === 'value') {
    // f(ρ) ∼ 2e^{−ρ}/ρ
    const names = argumentsOf(before);
    const isOfSame = isFunction(before) && !(says.isOfChance && after.some((k) => isCapital(k) && !highOf(k) && !names.has(plain(k)))) && [...lettersIn(after)].some((c) => names.has(c)) && [...signsOfLetters(after)].some((c) => signsOfLetters(before).has(c));
    if (isOfSame && !says('definesTilde') && (says('isAsymptotic') || (says('hasLimits') && !says('isOrderOfMagnitude')))) return 'is asymptotically equal to';
    return says('isAsymptoticallyEquivalent') ? 'is asymptotically equivalent to' : 'tilde sign';
  }
  // t ∼ L²/D beside t ∼ L/v ∼ 10³ s sets two times equal; a word beside it says more
  if (kind === 'scale' && says.estimates && lettersIn(after).size > 1) return 'tilde sign';
  if (kind === 'scale' && !says('definesTilde') && says('scales') && fits('scales as')) return 'scales as';
  if (says('isAsymptoticallyEquivalent')) return 'is asymptotically equivalent to';
  if (says.agreed && says.agreed !== 'scales as' && fits(says.agreed)) return says.agreed;
  if (says('isSimilar') && [...before, ...after].every((k) => (isCapital(k) && /^(−1|[*∗⊤T]|)$/.test(wordsIn(highOf(k) || { type: 'mrow', kids: [] }).replace(/\s/g, ''))) || (k.type === 'mo' && !isSign(k, '(),…')))) return 'is similar to';
  return !mayBeLaw && says('isEquivalence') && areOfOneKind(before, after) ? 'is equivalent to' : 'tilde sign';
}

/** The word of the ∼ at `i`: in d ∼ T^{−1/2} ∼ q^{−L} the second says what the first does, unless a law stands behind it. */
function wordInChain(kids, i, says, near) {
  const word = wordOfTilde(kids, i, says, near);
  const [before, after] = sidesOf(kids, i);
  let at = i - 1 - before.length;
  while (kids[at]?.type === 'mspace') at--;
  const first = before.length && kids[at] && unstruck(kids[at]) === '∼' ? stem(kids[at]).said || kids[at].said : null;
  if (!first || first === word || isLaw(withoutBrace(after)) || isDensity(withoutBrace(after))) return word;
  const isOfSize = (said) => /^(?:scales as|is of the order of|is asymptotically)/.test(said);
  return isOfSize(first) ? first : first === 'is distributed as' && isOfSize(word) ? 'tilde sign' : word;
}

const CURLY = {
  '≻': ['curly greater than', 'is preferred to', 'succeeds'], '≺': ['curly less than', 'is less preferred than', 'precedes'],
  '⪰': ['curly greater than or equal to', 'is at least as preferred as', 'succeeds or equals'], '≽': ['curly greater than or equal to', 'is at least as preferred as', 'succeeds or equals'],
  '⪯': ['curly less than or equal to', 'is at most as preferred as', 'precedes or equals'], '≼': ['curly less than or equal to', 'is at most as preferred as', 'precedes or equals'],
};

/** What a paper can define a ≺ as: the word, that of the turned sign, and both for the signs with a line below. */
const ORDERS = [
  [/^better than$/, ['is better than', 'is worse than', 'is at least as good as', 'is at most as good as']],
  [/^(?:at least )?as good as$|^no worse than$/, ['is better than', 'is worse than', 'is at least as good as', 'is at most as good as']],
  // the ⪰ beside it may be another order, A ⪰ 0
  [/^dominates$/, ['dominates', 'is dominated by', null, null]],
  [/^majori[sz]es$/, ['majorizes', 'is majorized by', 'majorizes', 'is majorized by'], ['strictly majorizes', 'is strictly majorized by', 'majorizes', 'is majorized by']],
  [/^refines$|^finer than$/, ['is finer than', 'is coarser than', 'is finer than or equal to', 'is coarser than or equal to']],
  [/^preferred (?:to|over)$/, ['is preferred to', 'is less preferred than', 'is at least as preferred as', 'is at most as preferred as']],
];
const TURNED = { 'worse than': 'better than', 'dominated by': 'dominates', 'majorized by': 'majorizes', 'majorised by': 'majorizes', 'coarser than': 'finer than' };
const NAME = String.raw`(?:the\s+|any\s+|another\s+)?(?:(?:rule|action|point|vector|solution|partition|policy|strategy|method|option|alternative)\s+)?([\p{L}][\p{L}\p{Nd}′*]{0,3})(?![\p{L}\p{Nd}])`;
const DEFINED = new RegExp(String.raw`\b(better than|worse than|(?:at least )?as good as|no worse than|dominates|dominated by|majori[sz]es|majori[sz]ed by|refines|finer than|coarser than|preferred (?:to|over))\s+${NAME}`, 'giu');
/** "τ is better than σ, written τ ≺ σ" and "write x ≻ y if x dominates y": the words of all six signs, or null. */
function orderDefinedIn(texts) {
  for (const text of texts) {
    if (!/[≺≻⪯⪰≼≽]/.test(text)) continue;
    for (const m of text.matchAll(DEFINED)) {
      const end = m.index + m[0].length;
      const behind = text.slice(end, end + 80).split(/[.;]\s/)[0];
      const front = text.slice(Math.max(0, m.index - 80), m.index).split(/[.;]\s/).at(-1);
      const after = /^[^≺≻⪯⪰≼≽]*?([\p{L}][\p{L}\p{Nd}′*]{0,3})\s*([≺≻⪯⪰≼≽])\s*([\p{L}][\p{L}\p{Nd}′*]{0,3})/u.exec(behind);
      const before = /([\p{L}][\p{L}\p{Nd}′*]{0,3})\s*([≺≻⪯⪰≼≽])\s*([\p{L}][\p{L}\p{Nd}′*]{0,3})(?=[\s,(“"]+(?:if|iff|when|whenever|means|to mean|to say|for|says|denotes?|and say)\b)[^≺≻⪯⪰≼≽]*$/u.exec(front);
      const [, left, sign, right] = after || before || [];
      if (!sign || (left === m[2]) === (right === m[2])) continue;
      const verb = m[1].toLowerCase();
      const [, plainly, beside] = ORDERS.find(([is]) => is.test(TURNED[verb] || verb));
      // λ ≺ μ beside λ ⪯ μ is the strict one of both
      const words = beside && texts.some((t) => /[≺≻]/.test(t)) && texts.some((t) => /[⪯⪰≼≽]/.test(t)) ? beside : plainly;
      // whether ≺ is the first of the words, better than
      const isFirst = (right === m[2]) === !TURNED[verb];
      // x ⪰ y may be "x dominates y" too: then ≻ does so strictly
      const isWeak = /dominate/.test(verb) && /[⪯⪰≼≽]/.test(sign);
      const told = isWeak ? ['strictly dominates', 'is strictly dominated by', 'dominates', 'is dominated by'] : words;
      const [low, high, lowOrEqual, highOrEqual] = /[≺⪯≼]/.test(sign) === isFirst ? told : [1, 0, 3, 2].map((n) => told[n]);
      return { '≺': low, '≻': high, '⪯': lowOrEqual, '≼': lowOrEqual, '⪰': highOrEqual, '≽': highOrEqual };
    }
  }
  return null;
}

/** ℝ², ℤ/2, 𝒪(1) and H²(X) are spaces and groups without a word on them. */
const isOfSpaces = (part) => part.some((k) => /^[ℝℂℚℤℍ𝔽𝕂𝒪]$/u.test(stem(k)?.text || '') || (isCapital(k) && !!highOf(k)?.upper));
/** |jm⟩, the 2⁺ of a nucleus and p with the index 1/2: states, which are coupled. */
const isOfStates = (part) => part.some((k) => holds(k, (y) => y.text === '⟩') || (stem(k)?.type === 'mn' && /^[+−±]$/.test(highOf(k)?.text || '')) || (stem(k)?.type === 'mi' && /^[1-9]\d?\/2$/.test(wordsIn(lowOf(k)))));
const isVector = (k) => (k?.type === 'mover' && k.accent && /^[→⃗\u20d7⟶]$/.test(k.script?.text || '')) || (/^m(sub|sup|subsup)$/.test(k?.type) ? isVector(k.base) : k?.type === 'mi' && /^[\u{1d41a}-\u{1d433}\u{1d482}-\u{1d49b}\u{1d6c2}-\u{1d6da}\u{1d736}-\u{1d74e}]$/u.test(k.text));

/** 𝛀 × 𝐔, 𝐉(𝐱) × 𝐱′ and 𝛀 × (𝐱 − 𝐲) in a paper on vectors: both sides are bold, and what brackets hold is too. Not 𝐗 × 𝐘 → 𝐙 and 𝐱 ∈ 𝐗 × 𝐘, of sets. */
function crosses(kids, i, says) {
  // \hat z and \vec z are vectors there; \hat X × \hat Y may be of sets
  const isMarked = (k) => k?.type === 'mover' && !!k.accent && /^[\^ˆ̂→⃗\u20d7⟶]$/.test(k.script?.text || '') && /^m(i|sub)$/.test(k.base?.type) && /^\p{Ll}$/u.test(plain(k.base));
  const isBold = (k) => isMarked(k) || (/^m(sub|sup|subsup|over)$/.test(k?.type) ? isBold(k.base) : k?.type === 'mi' && [...k.text].length === 1 && (/^(bf|bi)$/.test(k.face || '') || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]$/u.test(k.text)));
  // |\hat u × \hat m| is a length, and of \vec u × \hat m one has the arrow of a vector
  const own = (k) => (/^m(sub|sup|subsup)$/.test(k?.type) ? own(k.base) : k);
  const [one, other] = [own(kids[i - 1]), own(kids[i + 1])];
  const isBar = (k) => /^[|∣‖∥⦀]$/.test(stem(k)?.text || '');
  const isOfUnits = () => [one, other].every((k) => isMarked(k) || (isBold(k) && /^\p{Ll}$/u.test(plain(k.type === 'mover' ? k.base : k).normalize('NFKC')))) && ((isBar(kids[i - 2]) && isBar(kids[i + 2])) || ([one, other].some((k) => isMarked(k) && isVector(k))));
  if (!says('hasVectors') || (!says('hasCurls') && !isOfUnits())) return false;
  const row = kids.slice(Math.max(0, i - 12), i + 13);
  if (row.some((k) => isSign(k, '∈→⟶↦⊂⊆⊔∪∩⊗⊕≅'))) return false;
  // 𝐮|_Γ × 𝐧: the vector stands before the bar
  const [last, next] = [/^[|∣]$/.test(stem(kids[i - 1])?.text || '') && lowOf(kids[i - 1]) ? kids[i - 2] : kids[i - 1], kids[i + 1]];
  // 𝐕^∘ × 𝐕^•, the white points and the black ones
  if ([last, next].some((k) => /^[∘○•●]$/.test(highOf(k)?.text || ''))) return false;
  const held = (from, step) => { let depth = 0; for (let n = from; kids[n] && Math.abs(n - from) < 24; n += step) { const sign = stem(kids[n])?.text; if (kids[n].type === 'mo' || /^m(sub|sup|subsup)$/.test(kids[n].type)) { if (/^[([{]$/.test(sign)) depth += step; else if (/^[)\]}]$/.test(sign)) depth -= step; } if (!depth) return n; } return -1; };
  const isOfVectors = (from, to) => from >= 0 && to >= 0 && kids.slice(Math.min(from, to) + 1, Math.max(from, to)).some(isBold);
  // 𝛀/|𝛀| × 𝐯 and ∇Ψ × 𝐧: what the factors before it make is a vector
  const factors = kids.slice(Math.max(0, i - 6), i);
  const from = factors.findLastIndex((k) => isSign(k, '+−-=≤≥<>≈≡≔,;([{·⋅'));
  const isLeft = isBold(last) || factors.slice(from + 1).some((k) => stem(k)?.text === '∇' || (k.type === 'mfrac' && (isBold(k.top) || (k.top?.type === 'mrow' && k.top.kids.length === 1 && isBold(k.top.kids[0]))))) || (isSign(stem(last), ')]') && ((n) => (n === 0 ? isOfVectors(i - 1, n) : n > 0) && (n === 0 || isBold(kids[n - 1]) || (kids[n - 1].type === 'mo' && isOfVectors(i - 1, n))))(held(i - 1, -1))) || [last, /^msub(sup)?$/.test(last?.type) ? last.base : null].some((k) => k?.type === 'mrow' && (k.fenced || /^[|∣]$/.test(stem(k.kids.at(-1))?.text || '')) && k.kids.some((y) => isBold(y) || (y.type === 'mrow' && y.kids.some(isBold))));
  return isLeft && (isBold(next) || (isSign(next, '([') && isOfVectors(i + 1, held(i + 1, 1))) || (next?.type === 'mrow' && next.fenced && next.kids.some(isBold)));
}

/** What the signs are called that have several uses; null: the word they have already is true. */
function wordOfRare(sign, kids, i, says) {
  switch (sign) {
    case '⋈': case '⨝': return says('joinsTables') ? null : 'bowtie';
    case '⊎': case '⨄': case '⨃': case '⊍': return says('unitesDisjointly') ? null : /[⨃⊍]/.test(sign) ? 'union with dot' : says('hasMultisets') ? 'multiset union' : 'union with plus';
    // e ↠ e′ takes many steps, G ↠ H reaches all of H
    case '↠': return !says('isOnto') && (says('rewrites') || [kids[i - 1], kids[i + 1]].every((k) => /^[a-z]$/.test(plain(k)))) ? 'two-headed right arrow' : null;
    case '⇝': return says('rewrites') ? null : 'wavy right arrow';
    // ε ≍ (d + log n)/T is reckoned with
    case '≍': return says('isAlike') ? 'is equivalent to' : says('isAlikeInSize') || sidesBeside(kids, i).some(isReckoned) ? null : 'asymptotic sign';
    case '⊸': return says('isLinear') ? null : 'multimap arrow';
    case '⨿': case '∐': return says('hasCoproducts') ? null : says('unitesDisjointly') ? 'disjoint union' : 'coproduct sign';
    case '⊴': case '◁': case '⊲': case '◃': return says('isNormal') && !says('isIdeal') && !kids.some((k) => isSign(k, '▷⊳▹')) && isCapital(kids[i - 1]) && isCapital(kids[i + 1]) ? 'is a normal subgroup of' : null;
    default: return null;
  }
}
const RARE = /[⋈⨝⊎⨄⨃⊍↠⇝≍⊸⨿∐⊴◁⊲◃]/;
/** The words beside g ≃ η of what is only near. */
const APPROXIMATES = /\bapproximat|\bnearly\b|\bclose\s+to\b|\bto\s+(?:leading|first|lowest)\s+order\b/i;
/** An "as" at the end is that of f ≃ g as x → 0; "is expressed as a ≃ b", with nothing behind it, speaks of no limit. */
const LIMIT = /\bas\b[^.]{0,20}[→⟶↓↑]|\bas\s?$|\basymptotic|\bfor\s+(?:\w+\s+)?(?:large|small)\b/i;
const IMPLIES = /\bimpl(?:y|ies|ied|ication)|\bif\b|\bthen\b|\bhence\b|\bstatements?\b|\bdirection\b|\bprove|\bproof\b|\bshows?\b|\bconditions?\b/i;
/** f ≃ g, x → 0 and f ≃ g (x → 0); A ≃ B → C has a map behind it. */
const takesLimitBehind = (kids, i, arrow) => arrow > i && arrow - i < 3 * BESIDE && kids.slice(i, arrow).some((k) => k.type === 'mspace' || isSign(k, ',')) && /^[0-9∞]+$/.test(stem(kids[arrow + (isSign(kids[arrow + 1], '−+-') ? 2 : 1)])?.text || '');
/** h_{μν}: two Greek letters below or above. */
const isTensor = (part) => part.some((k) => [lowOf(k), highOf(k)].some((y) => y?.kids?.length > 1 && y.kids.every((z) => /^[α-ω]$/.test(plain(z)))));
const isBang = (k) => unstruck(k?.base || k) === '!';
/** Whether ! at `i` stands behind what may be counted, 5, n, N_k or (…). */
const isBehindNumber = (kids, i) => { const last = kids[i - 1]; return !!last && (stem(last)?.type === 'mn' || /^[a-zA-Zα-ω]$/.test(plain(last)) || /^[)\]!⌋⌉|]$/.test(stem(last)?.text || '')); };
const isOperandAt = (k) => !!k && k.type !== 'mspace' && (stem(k)?.type !== 'mo' || /^[([{⟨]$/.test(k.text || ''));
/** n!, (n − k)! and 5! with an operator, a bracket or the end behind it: a factorial wherever it stands. */
const isSureFactorial = (kids, i) => isBang(kids[i]) && isBehindNumber(kids, i) && !isOperandAt(kids[i + 1]);
/** Whether one of the ! of a formula is surely a factorial. */
const hasFactorial = (tree) => holds(tree, (x) => (x.kids || []).some((_, i, kids) => isSureFactorial(kids, i)));
/** (N − t)!: what is reckoned in brackets, up to the ! at `i`. */
function isReckonedBefore(kids, i) {
  if (stem(kids[i - 1])?.text !== ')') return false;
  for (let n = i - 2; n >= 0 && i - n < 3 * BESIDE && kids[n].text !== '('; n--) if (isSign(kids[n], '+−-') || kids[n].type === 'mn') return true;
  return false;
}
/**
 * The word for ! at `i`: T ! Δ is a type with what it does. One sure factorial
 * in a formula makes the others factorials too, X! (N − X)! below N!, and in a
 * paper that has any k! Γ(t) is one. `isCounted`: whether the formula has one.
 */
function wordOfBang(kids, i, says, isCounted) {
  // θ!(x), "there is one x with θ", and an effect in braces
  if (!isBehindNumber(kids, i) || (isSign(kids[i + 1], '{') && /^\p{Lu}$/u.test(plain(kids[i - 1]))) || (isSign(kids[i + 1], '(') && /^[α-ω]$/.test(plain(kids[i - 1])))) return 'exclamation mark';
  if (isSureFactorial(kids, i) || stem(kids[i - 1])?.type === 'mn' || isReckonedBefore(kids, i) || isCounted()) return 'factorial';
  const [last, next] = [plain(kids[i - 1]), plain(kids[i + 1])];
  // k! Γ(t) without another one: c!v is a process that sends v
  if (/^[i-nr]$/.test(last) && !(kids[i + 1]?.type === 'mi' && /^[a-z]$/.test(next))) return 'factorial';
  return says.hasFactorials && (/^[a-z]$/.test(last) || (!/^(?![KLMN])\p{Lu}$/u.test(last) && !/^\p{Lu}$/u.test(next))) ? 'factorial' : 'exclamation mark';
}

/** Adds to `out` the letters that stand at a ∘ with another letter: in a paper with x ∘ y, x ∘ x′ joins two of them and composes no maps of one name. */
function joinedWithOthers(tree, out) {
  holds(tree, ({ kids = [] }) => {
    kids.forEach((k, i) => {
      if (!isSign(k, '∘')) return;
      const names = [kids[i - 1], kids[i + 1]].map((y) => (y ? plain(y) : ''));
      if (names.every((y) => /^\p{L}$/u.test(y)) && names[0] !== names[1]) names.forEach((y) => out.add(y));
    });
    return false;
  });
}

/** (β_1 z | ⋯ | β_ℓ z), the columns of a matrix: with a second bar in its brackets or with dots a bar divides nothing. */
function isOfBlocks(kids, i) {
  if ([kids[i - 1], kids[i + 1]].some((k) => /^[…⋯⋱]$/.test(k?.text || ''))) return true;
  const isBar = (k) => /^[|∣]$/.test(k?.text || '') && !k.pair && !k.fence;
  for (const step of [-1, 1]) for (let n = i + step, depth = 0; kids[n]; n += step) {
    const sign = kids[n].text || '';
    if (/^[([{]$/.test(sign)) depth += step; else if (/^[)\]}]$/.test(sign)) depth -= step;
    if (depth < 0) break;
    if (!depth && isBar(kids[n])) return /^[([]$/.test(kids[0]?.text || '') || kids.slice(0, i).some((k) => /^[([]$/.test(k.text || ''));
  }
  return false;
}

/** Gives the signs of a formula the words the paper has a reason for, or their names; whether any changed. `near`: the words beside it. */
function weigh(tree, says, near = '') {
  let isTold = false;
  let isCounted = null;
  // ⊁ has the word of ≻, denied
  const tell = (k, word) => { const now = isStruck(k) ? negated(word) : word; if (k.said === now) return; k.said = now; isTold = true; };
  // in a poset 0 is the least of all
  const zeroIsMatrix = says('hasMatrices') || says('speaksOfMatrices') || !says('isOfPosets');
  /** A ⪯ L I and ∇²f ⪰ 0 are of matrices, whatever is preferred elsewhere. */
  const isOfMatrices = (kids, i) => !!kids && sidesBeside(kids, i).some((part) => part.some((k) => k.text === '∇' || stem(k)?.text === '∇') || (/^[I𝐈𝑰𝟏]$/u.test(plain(part.at(-1) || {})) && part.length < 4) || (zeroIsMatrix && part[0]?.text === '0' && part.slice(1).every((k) => k.type === 'mspace' || isSign(k, '.,;'))) || part.some((k) => k.type === 'mtable' || k.kids?.some((y) => y?.type === 'mtable')) || part.some((k) => highOf(k)?.mark === 'transpose' || /^[⊤⊺]$/.test(highOf(k)?.text || '') || (isCapital(k) && wordsIn(highOf(k)) === '−1'))) || (!!kids && says('hasMatrices') && [kids[i - 1], kids[i + 1]].every(isCapital));
  /** One name in a formula: 0 ⪯ A ⪯ B. */
  let hasMatricesHere = null;
  const hasMatrices = () => {
    const isIn = (kids) => kids.some((k, i) => (CURLY[unstruck(k)] && isOfMatrices(kids, i)) || (k && ((k.kids && isIn(k.kids)) || (k.rows || []).some(isIn))));
    return (hasMatricesHere ??= isIn(tree.kids || [tree]));
  };
  const curly = (sign, kids, i) => says.ofOrder(sign) || CURLY[sign][isOfMatrices(kids, i) || hasMatrices() ? 0 : says('ranks') ? 1 : says('isInOrder') ? 2 : says('prefers') ? 1 : says('orders') ? 2 : 0];
  const isXor = () => /\bXOR|\bexclusive[- ]?or|\bbit-?wise\b|\bmod(?:ulo)?[- ]\s*(?:2|two)\b/i.test(near) || (says('xors') && !says('sumsSurely'));
  /** Whether the paper gives ⊕ another meaning than that of a direct sum. */
  const isAnotherSum = says.isAnotherSum;
  /** Whether ⊕ is a direct sum: in every other paper that speaks of spaces, and of capitals where nothing is said of bits. */
  const sums = (last, next) => ![last, next].some(isWordAlone) && !isAnotherSum() && (says('sumsSurely') || (!says('flips') && !says('joinsEnds') && !says('adds') && [last, next].every((k) => isCapital(k) || k?.type !== 'mi')) || [last, next].some((k) => /^[\u{1d504}-\u{1d537}\u{1d56c}-\u{1d59f}]$/u.test(stem(k)?.text || '')));
  /** f ∘ g, π ∘ σ₁: letters one gives to maps. */
  const isMap = (k) => /^[fghFGHT\p{Script=Greek}]$/u.test(plain(k));
  // a rule of inference has a ⊢ above and below its line
  const isDerived = () => says('derives') || holds(tree, (y) => y.type === 'mfrac' && [y.top, y.bottom].every((z) => holds(z, (w) => isSign(w, '⊢'))));
  const wordOfBound = (sign) => (says('boundsUpToConstant') ? (sign === '≲' ? 'is up to constants at most' : 'is up to constants at least') : sign === '≲' ? 'is less than or similar to' : 'is greater than or similar to');
  const isBox = () => says('hasWaves') || says('isModal');
  const wordOfForcing = () => (says('forces') ? 'forces' : /\bsupports?\b/i.test(near) ? 'supports' : /\bsatisf/i.test(near) ? 'satisfies' : 'turnstile with two vertical bars');
  const visit = (x, isScript = false) => {
    if (/^m(sub|sup|subsup)$/.test(x.type)) for (const y of [x.base, lowOf(x), highOf(x)]) if (y && isSign(y, '□') && !y.said && isBox()) tell(y, 'box');
    // ⊢ by itself or as an index proves nothing
    for (const y of [...(x === tree ? [x, ...(x.kids?.length === 1 ? x.kids : [])] : []), lowOf(x), highOf(x)]) if (y && isSign(y, '⊢') && !y.said) tell(y, 'turnstile');
    // \dot w where w · x is told as well
    if (x.type === 'mover' && x.accent && /^[˙\u0307]$/.test(x.script?.text || '') && says.hasProducts) tell(x.script, 'with dot above');
    if (x.type === 'mover' && x.accent && /^[→⃗\u20d7⟶]$/.test(x.script?.text || '') && !says('hasVectors')) tell(x.script, 'with arrow above');
    // x left arrow would be an assignment
    if (x.type === 'mover' && x.accent && /^[←⟵↔⟷]$/.test(x.script?.text || '')) tell(x.script, `with left ${/[↔⟷]/.test(x.script.text) ? 'right ' : ''}arrow above`);
    // a relation with an index or a word above it, a ≻_i b, and the ≺ of O_≺(T), which is no relation there
    if (/^m(sub|sup|subsup|over|under|underover)$/.test(x.type) && !x.accent && CURLY[unstruck(x.base)] && !x.base.said) tell(x.base, curly(unstruck(x.base)));
    for (const y of [lowOf(x), highOf(x)]) if (CURLY[unstruck(y)] && (!y.said || y.said === CURLY[unstruck(y)][0])) tell(y, curly(unstruck(y)).replace(/^is /, ''));
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(x.type) && !x.accent && RARE.test(unstruck(x.base)) && !x.base.said) { const word = wordOfRare(unstruck(x.base), [], 0, says); if (word) tell(x.base, word); }
    if (x.type === 'msub' && unstruck(x.base) === '⊩' && !x.base.said) tell(x.base, wordOfForcing());
    // no statement implies another by an index: a step from one state to the next
    if (/^m(sub|sup|subsup)$/.test(x.type) && /^[⇒⟹]$/.test(unstruck(x.base)) && !x.base.said && !IMPLIES.test(near)) tell(x.base, 'double arrow');
    for (const y of [x.base, ...(x.kids || [])]) if (y?.text === '£' && !y.said && says('hasLieDerivatives')) tell(y, 'Lie derivative');
    if (/^m(sub|sup)$/.test(x.type) && unstruck(x.base) === '∼' && (isStruck(x.base) ? !x.base.said : /or similar|^is similar to$/.test(x.base.said || ''))) tell(x.base, says('isEquivalence') ? 'is equivalent to' : says('isSimilar') ? 'is similar to' : 'tilde sign');
    // f ≃_k g
    if (/^m(sub|sup|subsup)$/.test(x.type) && unstruck(x.base) === '≃' && !x.base.said && !says('isAsymptotic')) tell(x.base, 'similar-or-equal sign');
    // 𝒱 ≃ T with C^∞ below: as what, and no size
    if (/^m(under|over|underover)$/.test(x.type) && !x.accent && unstruck(x.base) === '≃' && (!x.base.said || /^is (?:asymptotically|similar or) equal to$/.test(x.base.said)) && ![x.script, x.low, x.high].some((y) => y && holds(y, (z) => isSign(z, '→⟶')))) tell(x.base, 'similar-or-equal sign');
    // z → 0 or "fixed α" above it: how something behaves there, and nothing is drawn
    if (/^m(under|over|underover)$/.test(x.type) && !x.accent && isSign(x.base, '∼') && /or similar|^is similar to$/.test(x.base.said || '') && [lowOf(x), highOf(x), x.script, x.low, x.high].some((y) => y && (holds(y, (z) => isSign(z, '→⟶↘↗≪≫')) || /\b(?:fixed|large|small|limit)\b/i.test(wordsIn(y))))) tell(x.base, 'tilde sign');
    // X =^d Y
    if (x.type === 'mover' && !x.accent && isSign(x.base, '=') && !x.base.said && /^d$/.test((x.script?.text || '').normalize('NFKC')) && says('isInLaw')) { tell(x.base, 'equals in distribution'); x.isToldWhole = true; }
    if (x.kids && says('pushesForward')) {
      const row = x.kids.filter((k) => k.type !== 'mspace');
      const isMeasure = (k) => /^(?:[μνηρλγξσωζπ]|[PQmℙℚ])$/u.test(plain(k?.base || k) || (k?.base || k)?.text || '') || /^[ℙℚℒ𝔪𝖒𝐏𝐐]$/u.test((k?.base || k)?.text || '');
      // and what (f ∘ g)_# α takes along may have any name
      const isPushed = (map, k) => isMeasure(k) || ((map.base?.text === ')' || map.base?.type === 'mrow') && isLetterLike(k));
      // φ_# η and T_#(…): a label κ_♯ has nothing behind it, and an adjoint f_♯ no measure
      row.forEach((k, i) => { if (/^m(sub|subsup)$/.test(k.type) && (isPushed(k, row[i + 1]) || (isSign(row[i + 1], '([') && (isPushed(k, row[i + 2]) || !says('hasAdjoints'))))) for (const y of kidsIn(lowOf(k))) if (isSign(y, '#♯') && !y.said) tell(y, 'pushforward'); });
    }
    // P_{Z ∣ Y}, a law under a condition
    if (/^m(sub|subsup)$/.test(x.type) && /^[PpQqℙ𝐏𝖯𝒫]$/u.test(plain(x.base) || x.base?.text || '') && says('isInLaw')) for (const y of kidsIn(lowOf(x))) if (isSign(y, '|∣') && y.role === 'rel' && (!y.said || y.said === 'vertical bar') && kidsIn(lowOf(x))[0] !== y) tell(y, 'given');
    // e ∼ f with a plus above it: a relation of the paper's own, by which nothing is drawn
    if (/^m(under|over|underover)$/.test(x.type) && !x.accent && isSign(x.base, '∼') && /or similar|^is similar to$/.test(x.base.said || '') && [x.script, x.low, x.high].some((y) => y && isSign(y, '+−±∓'))) tell(x.base, 'tilde sign');
    // a question mark above it asks whether it holds
    if (/^m(under|over|underover)$/.test(x.type) && !x.accent && isSign(x.base, '∼') && /or similar/.test(x.base.said || '') && [x.script, x.low, x.high].some((y) => y && isSign(y, '?'))) tell(x.base, says('isAsymptoticallyEquivalent') ? 'is asymptotically equivalent to' : 'tilde sign');
    // ≲_ε and one with a remark above bound as the others do; ⪅ is another sign
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(x.type) && !x.accent && /^[≲≳]$/.test(unstruck(x.base)) && !x.base.said) tell(x.base, wordOfBound(unstruck(x.base)));
    // "the constants in ≲"
    for (const y of x === tree && x.type === 'mo' ? [x] : x.kids?.length === 1 ? x.kids : []) if (/^[≲≳]$/.test(unstruck(y)) && !y.said) tell(y, wordOfBound(unstruck(y)).replace(/^is /, ''));
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(x.type) && !x.accent && isSign(x.base, '⊔⨆') && !x.base.said && !says('hasLattices') && (says('unitesDisjointly') || says('speaksOfDisjoint'))) tell(x.base, 'disjoint union');
    // an arrow over ∏ or over its upper end k − 1 gives the order of the factors, and no vector
    if (x.type === 'mover' && x.accent && /^m(?:row|under|over|underover|sub|sup|subsup)$/.test(x.base?.type || '') && /^[→⟶\u20d7⃗]$/.test(x.script?.text || '') && !x.script.said && (holds(x.base, (y) => isSign(y, '∏∑')) || (x.base.kids?.some((y) => y.type === 'mn') && x.base.kids.some((y) => isSign(y, '+−-'))))) tell(x.script, 'right arrow');
    // ⨁_i a_i for a maximum, and a ⊕_k b
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(x.type) && !x.accent && isSign(x.base, '⊕⨁') && !x.base.said && isAnotherSum()) tell(x.base, isXor() ? 'exclusive or' : 'circled plus');
    const isMarkedTilde = (k) => /^m(over|underover)$/.test(k.type) && isSign(k.base, '∼') && (k.accent || isSign(k.script || k.high, '⋅·˙.∗*∘')) && /or similar/.test(k.base.said || '');
    if (x === tree && isMarkedTilde(x)) tell(x.base, 'tilde');
    const kids = x.kids || [];
    // the second cell of an alignment of one line is a group behind the first
    kids.forEach((y, n) => { const [first] = n && y.type === 'mrow' && !y.fenced ? y.kids.filter((z) => z.type !== 'mspace' && !(z.type === 'mrow' && !z.kids.length)) : []; if (/^[≲≳]$/.test(first?.text || '')) first.isBehind = true; });
    // counted once for a row, however many signs ask
    let counted = null;
    const inRow = () => (counted ??= { bars: kids.filter((y) => /^[∥‖]$/.test(unstruck(stem(y)))).length, signs: kids.filter((y) => y.type !== 'mspace').length, hasLimit: kids.some((y) => /^lim(?:sup|inf)?$/.test(plain(y))), arrow: kids.findLastIndex((y) => isSign(y, '→⟶')) });
    kids.forEach((k, i) => {
      // ∇×_Γ, the curl on a surface
      if (/^m(sub|sup|subsup)$/.test(k.type) && isSign(k.base, '×') && !k.base.said && (stem(kids[i - 1])?.text === '∇' || crosses(kids, i, says))) tell(k.base, 'cross');
      // ∼ with a dot or a bar above is a relation of the paper's own, before no law
      if (isMarkedTilde(k)) tell(k.base, isLaw(sidesBeside(kids, i)[1]) ? 'is distributed as' : kids.length > 1 ? 'tilde sign' : 'tilde');
      // ⨍ is a mean, but not where the text speaks of a path, nor in a paper without one
      if (isSign(stem(k), '⨍⨎⨏') && !stem(k).said && (/\b(?:path|contour|line|loop)\s+integrals?\b/i.test(near) || !says('hasMeans'))) tell(stem(k), 'slashed integral');
      if (k.type !== 'mo') return;
      const sign = unstruck(k);
      // the double cosets H ∖ G / K
      if (sign === '∖' && !k.said && isSign(kids[i + 2], '/') && [kids[i - 1], kids[i + 1], kids[i + 3]].every(isCapital)) { tell(k, 'backslash'); return; }
      // f_{n!} for (f_n)_!
      if (sign === '!' && i && isScript && says.hasShrieks && !k.said && i === kids.length - 1 && isLetterLike(kids[i - 1])) tell(k, 'lower shriek');
      else if (sign === '!' && i && (!k.said || k.said === 'factorial') && wordOfBang(kids, i, says, () => (isCounted ??= hasFactorial(tree))) !== 'factorial') tell(k, 'exclamation mark');
      if (/^[≲≳]$/.test(sign) && !k.said && sidesBeside(kids, i)[1].some((y) => holds(y, isLetterLike)) && says('boundsUpToConstant')) tell(k, sign === '≲' ? 'is up to constants at most' : 'is up to constants at least');
      // T ≲ 5 K is about so much; of f ≲ g nobody knows
      else if (/^[≲≳]$/.test(sign) && !k.said && (i || k.isBehind || stem(sidesBeside(kids, i)[1][0])?.type !== 'mn') && kids[i + 1] && !sidesBeside(kids, i).some((part) => isAmount(part) && !isBound(part))) tell(k, sign === '≲' ? 'is less than or similar to' : 'is greater than or similar to');
      // the advice of P/poly
      else if (sign === '/' && !k.said && /^q?poly$/.test(plain(kids[i + 1])) && kids[i + 2]?.text !== '(') tell(k, 'slash');
      if (RARE.test(sign)) { const word = !k.said && wordOfRare(sign, kids, i, says); if (word) tell(k, kids.length === 1 ? word.replace(/^is /, '') : word); return; }
      const [last, next] = [kids[i - 1], kids[i + 1]];
      // the parts ∥ and ⊥: nothing stands beside the sign
      if (sign === '∥' && !k.said && (!last || isSign(last, '([{,;=')) && (!next || isSign(next, ')]},;='))) tell(k, 'parallel');
      else if (sign === '⊥' && inRow().bars > 0 && (!last || isSign(last, '([{,;=')) && (!next || isSign(next, ')]},;='))) { tell(k, 'perp'); return; }
      // α ∪ β ∈ H² and α ∩ [M]
      if (sign === '∩' && !k.said && says('hasCapProducts') && last && next && (isSign(next, '[') || (!isSign(next, '({') && (isSign(last, ')]') || highOf(last) || highOf(next))))) tell(k, 'cap');
      if (/^[∪∩]$/.test(sign) && !k.said && says('hasCups') && last && next && (sign === '∪' ? !isOfSets(kids, i) : [last, next].every((y) => (isLetterLike(y) && !isCapital(y)) || isSign(y, '[]')) && !(isSign(last, '[') || isSign(next, ']')))) tell(k, sign === '∪' ? 'cup' : 'cap');
      // φ ⊣⊢ ψ, typed as two signs
      if (sign === '⊣' && isSign(next, '⊢')) { if (isDerived() && !k.said) { tell(k, 'derives and is'); tell(next, 'derived from'); } else if (!next.said) tell(next, 'turnstile'); return; }
      if (sign === '⊢' && isSign(last, '⊣')) return;
      if (sign === '⊣' && says('isAdjoint') && !k.said && last && next) tell(k, 'is left adjoint to');
      // p | a_C, in a paper that has p ∤ b too, and ∑_{d|n} in one that speaks of divisors
      if (/^[|∣]$/.test(sign) && !k.pair && !k.fence && (!k.said || k.said === 'vertical bar') && last && next) {
        const isNumber = last.type === 'mn' || (isLetterLike(last) && !isCapital(last));
        let before = i - 2;
        while (kids[before]?.type === 'mspace') before--;
        const isBehindSemicolon = isSign(kids[before], ';');
        const isAlone = (i === 1 || isBehindSemicolon) && isLetterLike(last) && !lowOf(last) && !highOf(last) && (kids.length === 3 || k.role === 'rel' || isBehindSemicolon) && /^[a-dk-nqpvwπλℓ𝔭𝔮𝔞𝔡]$/u.test(plain(last)) && isLetterLike(next);
        if (isBarOfSet(kids, i) && !isBehindSemicolon) return;
        if ((k.role === 'rel' && says.deniesDivision && isNumber && !isOfBlocks(kids, i)) || (isAlone && says('divides') && (!says.isOfChance || isBehindSemicolon))) tell(k, 'divides');
      }
      // \Box φ, the operator of waves or of what is necessary, beside derivatives, and wherever it is named, "the operators ◇, □"; elsewhere a square is a square
      if (sign === '□' && !k.said && (isBox() || (kids.length > 1 && holds(tree, (y) => /^[∂∇]$/.test(y.text || ''))) || (says('hasProductsOfGraphs') && next && isCapital(next) && isCapital(last || {})))) tell(k, 'box');
      // the sign by itself, "where ⇒ denotes weak convergence"
      if (/^[⇒⟹]$/.test(sign) && !k.said && kids.length === 1 && /\b(?:denotes?|means?|marks?|signifies|represents?|indicates?|stands?\s+for)\b/i.test(near) && !IMPLIES.test(near)) tell(k, 'double arrow');
      if (sign === '∼' && !isStruck(k) && isInChain(kids, i)) { tell(k, isInChain(kids, i).isMeasured || says('isOrderOfMagnitude') ? 'is of the order of' : 'tilde sign'); return; }
      // a | ∼π: it relates nothing
      if (sign === '∼' && /^is (?:distributed as|similar to|equivalent to)/.test(k.said || '') && relatesNothing(kids, i)) { tell(k, loneTilde(kids, i)); return; }
      // "is about 5" is said of numbers: not of 2^{−j}, nor where the paper defines a ∼ b
      if (sign === '∼' && /^(?:is )?about$/.test(k.said || '') && !(next?.text === '0' && (!i || (isLetterLike(last) && !highOf(last) && kids.length < 5) || (isSign(last, ')') && isLetterLike(kids[0]) && kids.length < 9)) && says('isMeasured') && !says('definesTilde') && !says.hasOwnTilde) && (i || (next?.text === '0' && kids.length > 1)) && ((next?.text === '0' && (!kids[i + 2] || isSign(kids[i + 2], ',.;'))) || says('definesTilde') || isPowerOfLetters(next))) tell(k, wordInChain(kids, i, says, near));
      else if (sign === '∼' && (!k.said || /or similar|^is similar to$/.test(k.said))) tell(k, kids.length === 1 || relatesNothing(kids, i) ? loneTilde(kids, i) : wordInChain(kids, i, says, near));
      // (X, ≽): the relation itself
      else if (CURLY[sign] && !k.said) tell(k, !next || isSign(next, ')],') || !last || isSign(last, '(,') ? curly(sign, kids, i).replace(/^is /, '') : curly(sign, kids, i));
      else if (sign === '⊩' && !k.said) tell(k, wordOfForcing());
      // a field ⊃ −(4/5) x^{−3}: a term is no set
      else if (sign === '⊃' && !k.said && last && isSign(next, '−-+±')) tell(k, 'contains');
      // what the paper has one word for
      else if (sign === '⊕' && says.sum && last && next) { if (says.sum !== 'direct sum') tell(k, says.sum); }
      else if (sign === '⊕' && !k.said && last && next && !sums(last, next) && !sidesBeside(kids, i).some(isOfSpaces)) tell(k, isXor() ? 'exclusive or' : 'circled plus');
      else if (sign === '⊕' && k.said === 'circled plus' && isXor() && last && next) tell(k, 'exclusive or');
      else if (sign === '∘' && !k.said && last && next && !says('composes') && !([last, next].every((k) => /^[fgh]$/.test(plain(k))) || (says('maps') && isMap(last) && isMap(next)) || (plain(last) === plain(next) && !says.joined.has(plain(last))) || [last, next].some((y) => /^[⋯…]$/.test(y.text || '')))) tell(k, 'circle sign');
      else if (sign === '⊗' && !k.said && last && next && !says('multipliesTensors') && !sidesBeside(kids, i).some((part) => isOfSpaces(part) || isOfStates(part))) tell(k, 'circled times');
      // x ⋆ y is not x^⋆ y, nor x ⊥ y what x^⊥ y is; two measures μ ⊥ ν are singular, and of vectors u ⊥ n one is not independent
      else if (sign === '⋆' && !k.said && last && next && !isSign(last, '([{,=') && !isSign(next, ')]},=')) tell(k, 'star sign');
      // Y¹ ⊥ A ∣ X and (Y⁰, Y¹) ⊥ A ∣ X: no line stands on another given a third
      else if (sign === '⊥' && (!k.said || k.said === 'perpendicular') && says('isIndependent') && (isCapital(stem(last || {})) || isSign(last, ')}')) && isCapital(stem(next || {})) && kids.slice(i + 2).some((y) => isSign(y, '|∣') && y.role === 'rel' && !y.pair) && !kids.slice(0, i).some((y) => isSign(y, '|∣')) && kids.slice(0, i).filter((y) => isSign(y, '{')).length === kids.slice(0, i).filter((y) => isSign(y, '}')).length) {
        tell(k, 'is independent of');
        const bar = kids.slice(i + 2).find((y) => isSign(y, '|∣') && y.role === 'rel');
        if (!bar.said || bar.said === 'vertical bar') tell(bar, 'given');
      } else if (sign === '⊥' && (!k.said || k.said === 'perpendicular') && last && next && !isSign(last, '([{,=') && !isSign(next, ')]},=')) tell(k, wordOfPerp(kids, i, says, near));
      // Γ ⊢ ⊥ is falsity without a word on it
      else if (sign === '⊥' && (k.said === 'bottom' || (kids.length === 1 && !!k.said))) tell(k, says.hasTop || says('hasLeast') || (k.said === 'bottom' && kids.length > 1 && !isScript) || isSign(last, '⊢⊨⊃¬⇒←⟵') ? 'bottom' : isScript ? 'perp' : 'perpendicular sign');
      // tᶜ ∥ q − 1: tᶜ divides it and tᶜ⁺¹ does not
      else if (/^[∥‖]$/.test(sign) && (k.said === 'is parallel to' || (!k.said && (sign === '∥' || isStruck(k)))) && last && next && !isSign(last, '([{,=') && inRow().bars === 1) tell(k, says('divides') && stem(last)?.type === 'mi' && last.type === 'msup' && !says('isParallel') ? 'exactly divides' : says('isParallel') ? 'is parallel to' : says('runsInParallel') ? 'in parallel with' : 'parallel sign');
      // λ ⊢ n, also in a paper with an axiom where it speaks of integers
      else if (sign === '⊢' && !k.said && last && /^(mi|mn|msub)$/.test(next?.type) && !isCapital(next) && says('partitions') && (!isDerived() || (says('partitionsOfNumbers') && /^[α-ω]$/u.test(plain(last))))) tell(k, 'is a partition of');
      // Γ ⊢ A is said of assumptions
      else if (sign === '⊢' && !k.said && !/^[ΓΔ𝛤𝛥]$/u.test(plain(stem(last) || {})) && !isDerived()) tell(k, 'turnstile');
      else if (sign === '×' && !k.said && (stem(last)?.text === '∇' || (isVector(last) && isVector(next)) || crosses(kids, i, says))) tell(k, 'cross');
      // in the limit beside it, x → 0; elsewhere nobody knows whether two things are near or alike
      else if (sign === '≃' && (!k.said || k.said === 'is similar or equal to')) tell(k, sidesBeside(kids, i).some(isOfAlgebras) ? (says('namesAlgebras') ? 'is isomorphic to' : 'similar-or-equal sign') : APPROXIMATES.test(near) || sidesBeside(kids, i).every(isTensor) ? 'is approximately equal to' : LIMIT.test(near) || inRow().hasLimit || takesLimitBehind(kids, i, inRow().arrow) ? 'is asymptotically equal to' : sidesBeside(kids, i).some((part) => (part.some((k) => k.type === 'mn') || !!factorsOf(part)?.some(isConstant)) && !isOfSpaces(part)) || (says.nearsNumbers && !k.said) ? 'is approximately equal to' : 'similar-or-equal sign');
      // ◯ ⊔ L beside a circle, and wherever the paper unites what is disjoint
      else if (/^[⊔⨆]$/.test(sign) && !k.said && next && !says('hasLattices') && (says('unitesDisjointly') || says('speaksOfDisjoint') || [last, next].some((y) => isSign(y, '◯○⃝')))) tell(k, 'disjoint union');
      // a step e ⇒ e′ and a type A ⇒ B: letters by themselves say nothing that implies
      else if (/^[⇒⟹]$/.test(sign) && !k.said && last && next && inRow().signs === 3 && [last, next].every((y) => isLetterLike(y) && !/^[pqrφϕψχPQ]$/.test(plain(y))) && !IMPLIES.test(near) && !says.implies && !says('isAboutLogic')) tell(k, 'double arrow');
    });
    // a ∼ b ∼ c: one word for a chain
    let chain = [];
    const tellChain = () => { if (chain.length > 1 && chain.some((k) => k.said === 'is asymptotically equal to')) for (const k of chain) if (/^(?:tilde sign|is (?:equivalent|similar) to|is asymptotically equivalent to)$/.test(k.said || '')) tell(k, 'is asymptotically equal to'); chain = []; };
    for (const k of kids) if (isSign(k, '∼')) chain.push(k); else if (isSign(k, ',;')) tellChain();
    tellChain();
    for (const y of partsOf(x)) visit(y, isScript || (/^m(sub|sup|subsup)$/.test(x.type) && y !== x.base));
  };
  visit(tree.type === 'mo' ? { type: 'mrow', kids: [tree] } : tree);
  return isTold;
}
/** The signs it looks at, as they stand in MathML. */
const WEIGHED = /[⨍-⨏]|∖.*>\/<|[£⊔⨆⨁⊃⇏|∣∪∩⊣□∼≻≺⪰⪯≽≼⊢⊩⊕⊗×≃→⟶⃗←⟵↔⟷≁⊁⊀⋡⋠⊮≄≲≳≴≵∘⋆⊥∥‖∦!⇒⟹⋈⨝⊎⨄⨃⊍↠⇝≍⊸⨿∐⊴◁⊲◃˙\u0307]|poly/;

module.exports = { areOfOneKind, definesByTwoBounds, estimates, hasFactorial, IMPLIES, joinedWithOthers, reasonsIn, weigh, WEIGHED };
