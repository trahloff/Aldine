'use strict';
/**
 * What speaks for letters side by side in a formula being one name, and what
 * for a product or several places: the kinds of evidence that namescore.js
 * weighs. Everything is read from the author's source, by run and place.
 */

const MATH = 'equation|align|aligned|alignat|flalign|gather|multline|eqnarray|displaymath|math|dmath|IEEEeqnarray|subequations';
const SPANS = new RegExp(String.raw`(?<!\\)\$\$((?:(?!\n\s*\n)[^$])*?)\$\$|(?<!\\)\$((?:\\[^]|(?!\n\s*\n)[^$\\])+)\$|(?<!\\)\\\(([^]*?)\\\)|(?<!\\)\\\[([^]*?)\\\]|\\begin\{(${MATH})\*?\}([^]*?)\\end\{\5\*?\}`, 'g');
const FACES = { mathrm: 'upright', text: 'upright', textrm: 'upright', textnormal: 'upright', mbox: 'upright', hbox: 'upright', rm: 'upright', mathsf: 'sans', textsf: 'sans', sf: 'sans', mathbf: 'bold', textbf: 'bold', bf: 'bold', bm: 'bold', boldsymbol: 'bold', mathit: 'italic', textit: 'italic', it: 'italic', emph: 'italic', mathtt: 'program', texttt: 'program', tt: 'program', mathcal: 'script', mathscr: 'script', cal: 'script', scr: 'script', mathfrak: 'script', frak: 'script', mathbb: 'script', mathds: 'script' };
const blank = (text) => text.replace(/[^\n]/g, ' ');
const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** A formula with everything that is no letter of it made blank, at the same length. */
function lettersOf(tex) {
  return tex
    .replace(/\\(?:label|ref|eqref|cref|Cref|cite[a-z]*|tag|begin|end|hspace|vspace|kern|hskip|rule|color|includegraphics|operatorname|href|url|hyperref|resizebox|raisebox|phantom|hphantom|vphantom)\*?\s*(?:\[[^\]]*\]\s*)*(?:\{[^{}]*\}\s*){1,2}/g, blank)
    .replace(/\\(?:textcolor|colorbox)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/g, blank)
    .replace(/\\(?:text[a-z]*|mbox|hbox|intertext|shortintertext|emph)\*?\s*\{(?=[^{}]*[\s~$])[^{}]*\}/g, blank)
    .replace(/\\\\\s*\[[^\]]*\]/g, blank)
    .replace(/(?:\\hskip|\\kern|\\hspace|\\mkern|\\mskip|\\raise|\\lower)\s*-?[\d.]+\s*[a-z]{2}/g, blank)
    .replace(/\\[A-Za-z@]+\*?|\\[^]/g, blank);
}

/** The runs and single letters of a formula: [{ text, at, place, face, base, before, behind }]. */
function tokensOf(tex) {
  const bare = lettersOf(tex);
  const found = [];
  const stack = [];
  let script = null; // the sign that waits for what it raises or lowers
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i];
    if (/\s/.test(c)) continue;
    if (c === '_' || c === '^') { script = { sign: c, from: i }; continue; }
    if (c === '{') { stack.push(script || (stack.at(-1)?.sign ? { ...stack.at(-1), isInner: true } : {})); script = null; continue; }
    if (c === '}') { stack.pop(); script = null; continue; }
    if (!/[A-Za-z]/.test(c)) { script = null; continue; }
    let end = i + 1;
    while (/[A-Za-z]/.test(bare[end] || '')) end++;
    const inScript = script || (stack.at(-1)?.sign ? stack.at(-1) : null);
    // of x_ab only the a stands below
    const text = script ? c : bare.slice(i, end);
    const [, face] = /\\([A-Za-z]+)\*?\s*(?:\{\s*)?$/.exec(tex.slice(Math.max(0, i - 24), i)) || [];
    const held = /\{\s*\\(rm|sf|bf|it|tt|cal|scr|frak)\s+$/.exec(tex.slice(Math.max(0, i - 12), i))?.[1];
    const place = inScript ? (inScript.sign === '_' ? 'below' : 'above') : /^\s*(?:[([]|:(?![=:]))/.test(bare.slice(i + text.length)) ? 'call' : 'line';
    found.push({ text, at: i, place, face: FACES[held || face] || 'italic', isJoined: FACES[held || face] === 'italic', base: inScript ? tidy(tex.slice(Math.max(0, inScript.from - 30), inScript.from)).split(/[\s=+\-(,&]/).at(-1).slice(-16) : '', before: tex.slice(Math.max(0, i - 30), i), behind: tex.slice(i + text.length, i + text.length + 30), isAll: !bare.slice(0, i).trim() && !bare.slice(i + text.length).replace(/[.,;]/g, '').trim() && !/\\[A-Za-z]/.test(tex.replace(/\\(?:mathrm|text|textrm|rm|mathit|mathbf|bf|mathsf|sf|left|right|displaystyle|textstyle|,|;|!|quad)(?![A-Za-z])/g, '')) });
    i += text.length - 1;
    script = null;
  }
  return found;
}

/** The text of a paper from \begin{document} on, its own short commands for \begin{equation} written out. */
function textOf(source) {
  const own = [...source.definitions()].filter(([, { body, count }]) => !count && /^\s*\\(?:begin|end)\s*\{[A-Za-z]+\*?\}\s*$/.test(body || ''));
  /** \text{for $x$ large} inside a formula has dollars of its own: words, made blank before formulas are looked for. */
  const withoutDollars = (text) => {
    const out = [...text];
    for (const m of text.matchAll(/\\(?:text|textrm|textnormal|mbox|hbox|intertext|shortintertext)\s*\{/g)) {
      let [end, depth] = [m.index + m[0].length, 1];
      while (end < text.length && depth && end - m.index < 500) { if (text[end] === '\\') end++; else if (text[end] === '{') depth++; else if (text[end] === '}') depth--; end++; }
      const held = text.slice(m.index + m[0].length, end - 1);
      if (!depth && /[\s~$]/.test(held.trim())) for (let k = m.index + m[0].length; k < end - 1; k++) if (out[k] !== '\n') out[k] = ' ';
    }
    return out.join('');
  };
  return source.own().map((file) => {
    let text = source.plainLines(file).join('\n').replace(/^[^]*?\\begin\s*\{document\}/, '');
    for (const [name, { body }] of own) text = text.replace(new RegExp(`\\\\${name}(?![A-Za-z@])`, 'g'), () => body.trim());
    return withoutDollars(text).replace(/\\begin\s*\{(lstlisting|verbatim|minted|tikzpicture|algorithmic)\*?\}[^]*?\\end\s*\{\1\*?\}/g, blank);
  }).join('\n\n');
}

const FUNCTIONS = /^(?:tr|Tr|det|Det|diag|Diag|rank|rk|dim|codim|deg|ord|sgn|sign|exp|log|ln|lg|sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|arg|argmin|argmax|min|max|inf|sup|lim|limsup|liminf|ker|Ker|coker|im|Im|Re|id|Id|Hom|End|Aut|Ext|Tor|Spec|Proj|Pic|Gal|Res|res|Ind|ind|supp|span|Span|conv|dist|diam|vol|Vol|area|div|grad|curl|rot|Ric|Hess|cov|Cov|var|Var|corr|Pr|erf|erfc|lcm|gcd|mod|proj|sech|csch|Lip|Sym|Alt|Stab|Fix|Int|cl|int|ad|Ad|ev|pr|lk|st|ch|Ch|Td|len|size|card|vec|rad|relu|ReLU|softmax|sigmoid|KL|MI|MSE|RMSE|MAE|Li|Ei|Si|Ci)$/;
const UNITS = /^(?:[fpnumkcdM]?m|[kMGTm]?eV|[mkun]?g|[fpnum]s|[kMGT]?Hz|[kMG]?pc|[kMG]?yr|[hkMG]?Pa|[mk]?bar|[mk]?mol|[mkMG]?W|[mk]?V|[mun]?A|kJ|mJ|[mk]?N|mK|[mu]?T|dB|dBm|mL|ml|kcal|cal|erg|rad|mrad|sr|deg|arcsec|arcmin|hr|min|sec|Jy|mJy|ppm|rpm|kB|MB|GB)$/;
const ELEMENTS = /^(?:He|Li|Be|Ne|Na|Mg|Al|Si|Cl|Ar|Ca|Sc|Ti|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|Rb|Sr|Zr|Nb|Mo|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|Xe|Cs|Ba|La|Ce|Pr|Nd|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Po|Rn|Ra|Th|Pa|Np|Pu)$/;
const GROUPS = /^(?:P?S?[GS]L|S?O|P?S?U|U?Sp|G?Sp|SU|SO|Spin|Pin|GL|SL|PGL|PSL|PSU|CP|RP|HP|GSp|Mp|BV|BMO|VMO|CAT|ZF|ZFC|PA|NP|PSPACE)$/;
const INDEX_WORDS = /^(?:max|min|opt|ref|eff|tot|avg|av|loc|obs|pred|init|in|out|on|off|up|lo|low|high|down|left|right|top|bot|old|new|next|prev|last|first|start|stop|end|int|ext|res|rel|abs|crit|cr|eq|sat|th|exp|err|est|emp|sim|data|sys|stat|syst|rms|norm|mean|med|std|var|bg|sig|sc|sp|sub|cut|cutoff|fix|thr|cpl|ind|dep|rad|vib|rot|trans|kin|pot|mag|el|em|ph|ex|gs|vac|air|gas|liq|sol|ion|cm|lab|cl|qm|class|cl|src|tgt|pos|neg|true|false|real|fake|model|full|half|free|bound|train|test|val|dev|iso|geo|mix|diff|conv|cond|adv|reg|wd|lr|op|et|an|ab|nr|ur|red|perf|sep|alg|cris|univ|gen|can|std|un|bd|bdd|disp|strat|glob|post|pre|pop|ave|sh|tr|te|inj|inf|sup|esc|vir|gal|halo|disk|sun|dm|de|ps|pv|sv|dof|fid|drag|damp|noise|signal)$/;
/** Short forms that many papers use without explaining them, and short names of categories. */
const KNOWN = /^(?:SM|CP|CPT|CPV|UV|IR|RG|EFT|QCD|QED|QFT|CFT|SUSY|SYM|LO|NLO|NNLO|LL|NLL|DM|DE|GR|GW|BH|BHs|NS|WD|AGN|SN|CMB|BAO|SED|SFR|SNR|FWHM|PSF|RA|RMS|CDF|PDF|PMF|MLE|MAP|OLS|GLS|IV|DID|ATE|ATT|CATE|AR|MA|ARMA|VAR|GARCH|MC|MCMC|HMC|VI|ELBO|EM|KL|JS|MMD|GP|RKHS|SVM|SVD|PCA|ICA|LDA|QDA|SDP|LP|QP|MIP|ILP|SAT|CNF|DNF|SGD|GD|MLP|FC|FFN|CNN|RNN|LSTM|GRU|GNN|GCN|GAN|VAE|LLM|MHA|BN|LN|RL|MDP|POMDP|DP|PPO|DQN|IoU|mAP|AP|AUC|ROC|TP|FP|TN|FN|TPR|FPR|TNR|FNR|PPV|NPV|BCE|CE|GT|ID|OOD|BLEU|PSNR|SSIM|FID|FLOPs|CPU|GPU|MPC|PID|LQR|LQG|LMI|CBF|CLF|BS|UE|MIMO|OFDM|SINR|SIR|AWGN|BER|CSI|RIS|DFT|FFT|IFFT|STFT|DCT|HF|GGA|LDA|PBE|HOMO|LUMO|SOC|BZ|BCS|BEC|FM|AFM|FQHE|QHE|TI|ODE|PDE|SDE|BSDE|BVP|IVP|CFL|DG|FEM|FE|FV|FD|DNS|LES|RANS|DOF|dof|WKB|KdV|NLS|KPZ|GUE|GOE|GSE|RMT|LLN|CLT|LDP|iid|TV|UMP|CAT|ZFC|ZF|CH|GCH|MA|PFA|MM|AD|HOD|CR|RR|OR|HR|CI|SE|SD|BMI|GDP|CPI|TFP|CES|CRRA|CARA|FOC|SOC|IC|PC|NE|SPE|PBE|BNE|RMSE|MSE|MAE|MAPE|Alg|CAlg|Set|Sets|sSet|Cat|Mod|LMod|RMod|Vect|Vec|Grp|Ab|Top|Sch|Aff|Fun|Map|Maps|Sh|Shv|PSh|Coh|QCoh|IndCoh|Perf|Rep|Gr|Fl|Bun|Hilb|Quot|Sym|Mor|Ob|Lie|Ch|Ho|Nat|Lan|Ran|Tot|Fib|Cart|Cof|THH|TC|TP|HH|HC|HP|MU|BP|KO|KU|ko|ku|tmf|TMF|MCG|Mod|Out|Inn|Isom|Iso|Diff|Homeo|Conf|Teich|CH|NS|Nm|Tr|Frob|Cl|Br|Sel|Jac|Alb|Div|Cl|CAT|RCD|CD|MCP|BD|BE|FI|VI|WF|WO|ORD|Ord|Card|cf|otp|dom|cod|ran|rng|lh|tp|qf|acl|dcl|Th|RM|SU|NP|coNP|PSPACE|EXP|NEXP|BPP|BQP|QMA|MIP|IP|AM|PH|FPT|XP|APX|PTAS|TIME|SPACE|NC|AC|TC|ACC)$/;
const PLACES = /^(?:[a-d]+|[i-nq]+|[p-s]+|[u-z]+)$/i;
const STOP = new Set('a an and as at be by do for he if in is it me my no not of on or so the to up us we de la le les et du des en un une el los las del al y di il da do das dos e o em no na der die das und von zu im'.split(' '));

/** The evidence of a paper, `names` being those already known: { runs: Map from "run place" to what stands there, of(run, place): [names of kinds], words: how many words its text has }. */
function gatherEvidence(source, names = source.namesGiven()) {
  const text = textOf(source);
  const [runs, singles] = [new Map(), new Map()];
  const spans = [];
  SPANS.lastIndex = 0;
  for (let m; (m = SPANS.exec(text)); ) {
    // from the end of one formula to the begin of the next: words
    if (m[0][0] === '$' && /(?:\b[A-Za-z]?[a-z]{2,}[\s,.;:]+){4}/.test(lettersOf(m[0]))) { SPANS.lastIndex = m.index + 1; continue; }
    const k = [1, 2, 3, 4, 6].find((n) => m[n] !== undefined);
    const from = m.index + m[0].indexOf(m[k]);
    spans.push([m.index, m.index + m[0].length]);
    for (const token of tokensOf(m[k])) {
      const spot = { ...token, at: from + token.at, span: spans.length - 1 };
      if (token.text.length === 1) { singles.set(token.text, [...(singles.get(token.text) || []), spot]); continue; }
      const key = `${token.text} ${token.place}`;
      const own = runs.get(key) || { run: token.text, place: token.place, at: [] };
      own.at.push(spot);
      runs.set(key, own);
    }
  }
  const byRun = Map.groupBy(runs.values(), (o) => o.run);
  // the words without the formulas, with a mark for each
  let prose = '';
  let at = 0;
  const startOf = [];
  for (const [from, to] of spans) { prose += text.slice(at, from); startOf.push(prose.length); prose += ' ¤ '; at = to; }
  prose += text.slice(at);
  const clean = (t) => t.replace(/\\(?:cite[a-z]*|ref|eqref|label|cref|Cref|input|include|includegraphics|begin|end|bibliography[a-z]*|url|href)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g, ' ').replace(/\\[A-Za-z@]+\*?/g, ' ');
  const proseWords = clean(prose).match(/\p{L}[\p{L}\d]*/gu) || [];
  const tokens = new Map();
  for (const w of proseWords) tokens.set(w, (tokens.get(w) || 0) + 1);
  const lower = new Map();
  for (const [w, n] of tokens) lower.set(w.toLowerCase(), (lower.get(w.toLowerCase()) || 0) + n);
  const long = [...lower.keys()].filter((w) => w.length > 3);
  const firsts = new Map(); // first letters of words in a row -> how often
  const small = proseWords.map((w) => w.toLowerCase());
  for (let i = 0; i < small.length; i++) for (let n = 2; n < 6 && i + n <= small.length; n++) { const list = small.slice(i, i + n); if (list.some((w) => STOP.has(w) || w.length < 3)) break; const key = list.map((w) => w[0]).join(''); firsts.set(key, (firsts.get(key) || 0) + 1); }
  const bracketed = new Set([...prose.matchAll(/\(\s*(?:\\\w+\s*\{\s*)?([A-Za-z]{2,8})s?\s*(?:\}\s*)?[),;]/g)].map((m) => m[1]));
  const around = (spot) => { const from = startOf[spot.span]; const words = (t) => clean(t).match(/\p{L}{2,}/gu)?.map((w) => w.toLowerCase()) || []; return { before: words(prose.slice(Math.max(0, from - 90), from)).slice(-6), behind: words(prose.slice(from + 3, from + 90)).slice(0, 6), sentence: words((/[^.!?]{0,260}$/.exec(prose.slice(0, from)) || [''])[0] + ' ' + (/^[^.!?]{0,220}/.exec(prose.slice(from + 3)) || [''])[0]) }; };
  const isUpright = (x) => x.face === 'upright' || x.face === 'sans';
  const isInitials = (words, run) => { const c = run.toLowerCase(); for (let i = 0; i + c.length <= words.length; i++) if ([...c].every((x, k) => words[i + k][0] === x && words[i + k].length > 2)) return true; return false; };
  const isThrough = (word, run) => { let k = -1; for (const c of run) { k = word.indexOf(c, k + 1); if (k < 0) return false; } return word[0] === run[0]; };
  /** Two letters with \cdot, \times, a thin gap or only a blank between: a product. */
  const products = new Set();
  for (const [from, to] of spans) for (const m of text.slice(from, to).matchAll(/(?<![A-Za-z\\])(?=([A-Za-z])\s*(?:\\(?:cdot|times|ast|circ|otimes)(?![A-Za-z])|\\[,;:!]|\*)\s*([A-Za-z])(?![A-Za-z]))/g)) products.add(m[1] + m[2]);
  const wordsIn = (list) => new Set(list.flatMap((t) => clean(t).match(/\p{L}{2,}/gu) || []));
  const headings = wordsIn([...text.matchAll(/\\(?:(?:sub)*section|chapter|paragraph|caption|title)\*?\s*(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g)].map((m) => m[1]));
  const titles = wordsIn([...text.matchAll(/\\bibitem[^]*?(?=\\bibitem|\\end\s*\{thebibliography\})/g)].map((m) => m[0]));

  function of(run, place) {
    const kinds = [];
    const say = (is, kind) => { if (is) kinds.push(kind); };
    const own = runs.get(`${run} ${place}`);
    const spots = own?.at || [];
    const all = (byRun.get(run) || []).flatMap((o) => o.at);
    const isBelow = place === 'below' || place === 'above';
    const where = isBelow ? 'index' : 'line';
    const letters = [...run];
    const distinct = [...new Set(letters)];
    kinds.push(`place ${place}`);
    // the look
    const here = spots.filter(isUpright).length;
    say(here && 2 * here >= spots.length, `upright there, ${where}`);
    say(!here && all.some(isUpright), `upright elsewhere, ${where}`);
    say(spots.some((x) => x.face === 'bold'), 'bold there');
    say(spots.some((x) => x.face === 'script'), 'script there');
    const shape = /^[a-z]+$/.test(run) ? 'small' : /^[A-Z]+$/.test(run) ? 'capitals' : /^[A-Z][a-z]+$/.test(run) ? 'a capital first' : /^[a-z]+[A-Z]+$/.test(run) ? 'small before capitals' : 'mixed';
    kinds.push(`${shape} ${run.length > 4 ? '5+' : run.length}, ${where}`);
    say(run.length > 2 && /[aeiouy]/i.test(run) && /[^aeiouy]/i.test(run), 'can be spoken');
    say(run.length > 2 && !/[aeiouy]/i.test(run), 'no vowel');
    // what is known of it
    say(FUNCTIONS.test(run), `a function, ${place === 'call' ? 'call' : where}`);
    const isBehindNumber = (x) => /\d\s*(?:\\[,;: ]\s*|~|\{\s*|\\(?:mathrm|text|textrm|rm)\s*\{?\s*|\\hspace\{[^}]*\}\s*)*$/.test(x.before) || (/^\s*(?:\\(?:mathrm|text|textrm|rm)\s*\{?\s*)?$/.test(x.before.replace(/^[^]*\$/, '')) && /\d[\s~]*$/.test(prose.slice(0, startOf[x.span])));
    say(UNITS.test(run) && !isBelow && !spots.some(isBehindNumber), 'a unit, no number before it');
    say(UNITS.test(run) && !isBelow && spots.some(isBehindNumber), 'a unit behind a number');
    say(ELEMENTS.test(run), 'an element');
    say(GROUPS.test(run), 'a group');
    say(INDEX_WORDS.test(run) && isBelow, 'a word of indices');
    say(KNOWN.test(run), `a known short form, ${shape === 'capitals' ? 'capitals' : 'other'}`);
    say(place === 'above' && /^(?:th|st|nd|rd)$/.test(run) && spots.some((x) => /(?:\d|(?:^|[^A-Za-z\\])[a-zA-Z]|[)}])$/.test(x.base) || !x.base), 'the ending of an ordinal');
    say(spots.some((x) => x.isJoined), 'set as an italic word');
    say(!spots.some((x) => x.isJoined) && all.some((x) => x.isJoined), 'an italic word elsewhere');
    // what a first letter often does to the next
    say(/^d[a-zA-Z]$|^(?:d[a-zA-Z]){2,}$/.test(run) && !isBelow, 'd before a letter');
    say(/^[DTB][A-Za-z]$/.test(run), 'D, T or B before a letter');
    say(/^i/.test(run) && place === 'above' && spots.some((x) => /(?:^|[^A-Za-z])e$/.test(x.base)), 'i behind e raised');
    const inText = tokens.get(run) || 0;
    const isSmallWord = STOP.has(run.toLowerCase());
    say(!isSmallWord && inText > 0 && inText < 3, `in the text, ${run.length > 2 ? 'long' : 'short'}`);
    say(!isSmallWord && inText > 2, `often in the text, ${run.length > 2 ? 'long' : 'short'}`);
    say(isSmallWord && inText > 2, 'a small word of the text');
    say(shape !== 'capitals' && (tokens.get(run.toUpperCase()) || 0) > 1, 'its capitals in the text');
    say(bracketed.has(run) || (shape !== 'capitals' && bracketed.has(run.toUpperCase())), 'in brackets in the text');
    // its letters
    const alone = distinct.filter((c) => (singles.get(c) || []).some((x) => x.face === 'italic')).length;
    kinds.push(`${!alone ? 'no letter' : alone < distinct.length ? 'some letters' : 'all letters'} alone, ${where}`);
    const often = distinct.filter((c) => (singles.get(c) || []).length > 4).length;
    say(often === distinct.length, `each letter often alone, ${where}`);
    say(alone > 0 && all.length > Math.max(...distinct.map((c) => (singles.get(c) || []).length)), 'more often than any of its letters alone');
    const counting = distinct.filter((c) => (singles.get(c) || []).some((x) => x.place === 'below' || x.place === 'above')).length;
    kinds.push(`${!counting ? 'no letter' : counting < distinct.length ? 'some letters' : 'all letters'} as an index, ${where}`);
    const atBase = isBelow ? [...new Set(spots.map((x) => x.base))].filter(Boolean) : [];
    const atThose = (x) => atBase.includes(x.base) && x.place === place;
    say(isBelow && distinct.some((c) => (singles.get(c) || []).some(atThose)), 'a letter of it alone at the same base');
    say(isBelow && !distinct.some((c) => (singles.get(c) || []).some(atThose)) && [...singles.values()].flat().some(atThose), 'other letters alone at the same base');
    say(letters.every((c, i) => !i || c.charCodeAt() - run.charCodeAt(i - 1) === 1), 'in the order of the alphabet');
    say(distinct.length < letters.length && distinct.length === 1, 'one letter again');
    say(PLACES.test(run), `letters of places, ${where}`);
    say(run.length > 1 && byRun.has([...letters].reverse().join('')) && distinct.length > 1, 'turned round too');
    const spotsOf = (c) => (singles.get(c) || []).filter((x) => x.face === 'italic');
    const isTold = (c) => spotsOf(c).some((x) => x.isAll);
    const told = distinct.filter(isTold).length;
    kinds.push(`${!told ? 'no letter' : told < distinct.length ? 'some letters' : 'each letter'} by itself in the text, ${where}`);
    const carries = (c) => spotsOf(c).some((x) => x.place === 'line' && /^\s*\}?\s*[_^]/.test(x.behind));
    say(!isBelow && distinct.every(carries), 'each letter with an index of its own elsewhere');
    say(!isBelow && !distinct.every(carries) && carries(run.at(-1)) && spots.some((x) => /^\s*\}?\s*[_^]/.test(x.behind)), 'the last letter with an index elsewhere too');
    say(!isBelow && distinct.length > 1 && letters.slice(1).some((c, i) => products.has(letters[i] + c) || products.has(c + letters[i])), 'its letters with a sign or a gap between elsewhere');
    // what else stands there
    const inOthers = distinct.filter((c) => [...byRun].some(([o, list]) => o !== run && o.length < 4 && o.includes(c) && !names.has(o) && list.some((l) => l.at.some((x) => x.face === 'italic')))).length;
    kinds.push(`${!inOthers ? 'no letter' : inOthers < distinct.length ? 'some letters' : 'all letters'} in other rows, ${where}`);
    const others = [...runs.values()].filter((o) => o.place === place && o.run !== run);
    const isPlain = (o) => o.at.some((x) => x.face === 'italic') && !(names.has(o.run) || (o.run.length > 2 && INDEX_WORDS.test(o.run)));
    const mates = others.filter((o) => o.run.length === run.length && isPlain(o) && letters.filter((c, i) => o.run[i] === c).length === run.length - 1).length;
    say(mates === 1, 'one with another letter'); say(mates > 1, 'more with another letter');
    const sisters = isBelow ? others.filter((o) => o.at.some(atThose)) : [];
    say(sisters.some((o) => !isPlain(o)), 'names at the same base');
    say(sisters.some((o) => isPlain(o)), 'other letters side by side at the same base');
    // the words around
    const places = all.slice(0, 40).map(around);
    const low = run.toLowerCase();
    const begins = (w) => w.length > run.length + 1 && w.startsWith(low);
    const near = places.some(({ before, behind }) => [...before.slice(-4), ...behind.slice(0, 4)].some(begins));
    say(near, `begins a word close by, ${run.length > 2 ? 'long' : 'short'}`);
    say(!near && places.some(({ sentence }) => sentence.some(begins)), `begins a word of the sentence, ${run.length > 2 ? 'long' : 'short'}`);
    const begun = long.filter(begins).reduce((n, w) => n + lower.get(w), 0);
    say(!near && begun > 4, `begins words of the paper, ${run.length > 2 ? 'long' : 'short'}`);
    const isNear = places.some(({ before, behind }) => isInitials(before, run) || isInitials(behind, run));
    say(isNear, 'first letters of words close by');
    say(!isNear && places.some(({ sentence }) => isInitials(sentence, run)), 'first letters of words of the sentence');
    say(!isNear && (firsts.get(low) || 0) > 1, 'first letters of words of the paper');
    say(run.length > 2 && !near && places.some(({ before, behind }) => [...before.slice(-4), ...behind.slice(0, 4)].some((w) => w.length > run.length + 1 && isThrough(w, low))), 'letters of a word close by, in order');
    say(run.length === 2 && !near && places.some(({ before, behind }) => [...before.slice(-3), ...behind.slice(0, 3)].some((w) => w.length > 5 && w[0] === low[0] && w.slice(2, -2).includes(low[1]))), 'two letters of a word close by');
    say(headings.has(run), 'in a heading or caption');
    say(titles.has(run), 'in a title that is cited');
    say((byRun.get(run) || []).some((o) => (o.place === 'below' || o.place === 'above') !== isBelow), `at the other kind of place too, ${where}`);
    // how it stands
    const n = spots.length;
    kinds.push(n < 2 ? 'once' : n < 5 ? 'two to four times' : n < 20 ? 'five times or more' : 'twenty times or more');
    say(all.some((x) => x.isAll), 'a formula of its own');
    say(all.some((x) => x.isAll && /^\s*(?:is|are|be|denotes?|stands?|means?|represents?|refers|the|for\s+the|as\s+the)\b/.test(clean(prose.slice(startOf[x.span] + 3, startOf[x.span] + 40)))), 'the text goes on to explain it');
    say(all.some((x) => x.isAll && /\b(?:the|an?|its|each|every|this|of|called|by)\s+(?:\p{L}+[\s-]+){0,2}$/u.test(clean(prose.slice(Math.max(0, startOf[x.span] - 60), startOf[x.span])))), 'an article before it');
    const part = (is) => 2 * spots.filter(is).length >= n && n > 0;
    say(!isBelow && part((x) => /(?:[A-Za-z]|\\[a-z]+)\s*(?:\\[,;! ]\s*)*$/.test(x.before.replace(/\\(?:mathrm|text|textrm|rm|left|right|big|cdot|times|in|to|le|ge|quad|qquad|frac|sum|int|log|exp|ln|sin|cos|max|min)\s*[{(]?\s*$/, '')) && !/\\(?:mathrm|text|textrm|operatorname|mathit|mathbf)\s*\{\s*$/.test(x.before)), 'a letter before it');
    say(!isBelow && part((x) => /^\s*(?:\\[,;! ]\s*)*(?:\\(?!cdot|times|in|to|le|ge|quad|qquad|right|big|end|equiv|approx|sim|leq|geq|ne|neq|subset|rightarrow|,|;)[a-z]+|[A-Za-z])/.test(x.behind.replace(/^\s*\}/, ''))), 'a letter behind it');
    say(!isBelow && !UNITS.test(run) && part(isBehindNumber), 'a number before it');
    say(!isBelow && part((x) => /^\s*\}?\s*_/.test(x.behind)), 'an index behind it');
    say(!isBelow && part((x) => /^\s*\}?\s*\^/.test(x.behind)), 'something raised behind it');
    say(!isBelow && spots.some((x) => /^\s*\}?\s*(?:=|:=|\\equiv|\\in(?![a-z]))/.test(x.behind) && /(?:^|[,;(&]|\\\\)\s*(?:\\[a-z]+\s*\{\s*)?$/.test(x.before)), 'begins an equation');
    say(isBelow && spots.some((x) => /,\s*$/.test(x.before) || /^\s*,/.test(x.behind)), 'beside a comma in its index');
    return kinds;
  }
  return { runs, of, words: proseWords.length };
}

module.exports = { gatherEvidence };
