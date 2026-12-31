/**
 * Letters typed as a product that are one name: to TeX, $TP$ is T times P. A
 * product must never be told as a word, so a name needs evidence in the paper,
 * and where it is thin the letters stay. What shows a name:
 *
 *   given   a formula gives it a value no product takes, $Done \gets$, $pk = (a, b)$
 *   kinds   TP, FN and FPR where two of their kind stand in formulas
 *   called  "dark energy (DE)", "the dark energy $\rho_{DE}$", "the solar wind has $n_{sw}$"
 *   prose   an abbreviation of the text
 *   set     upright elsewhere
 *   label   an index none of whose letters stands anywhere by itself, or that is a word
 *   key     letters the paper never has apart, and pk and sk in a paper on encryption
 *   group   SU(2) in a paper on groups
 *
 * A name that only an index proves is one only there (`below`), unless none of
 * its letters stands by itself: beside \phi_{GR}, |GR| is a product. One that
 * the words prove, "tile painting (TP)", is one on the line where it has an
 * index, a power or an argument, TP_2. A constant C and an N that goes to
 * infinity are parts of no name an index proves: B_{CN}.
 */
const MATH = /\\begin\s*\{(equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat|tikzpicture)\*?\}.*?\\end\s*\{\1\*?\}|\$\$.*?\$\$|\\\[.*?\\\]|\\\(.*?\\\)|(?<!\\)\$[^$]*\$/gs;
const CALLS = /\\(?:[a-zA-Z]*(?:ref|cite)[a-zA-Z]*|label|input|include|includegraphics|usepackage|begin|end)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g;
const SET = /\\(?:text\w*|[mhf]box|math(?:rm|sf|it|tt|bf)|operatorname|label|(?:eq)?ref|cite\w*|begin|end|tag|[hv]space|color|textcolor|bm|boldsymbol)\*?\s*\{[^{}]*\}/g;
/** What is no name whatever shows it: dx, Roman numbers, short words, and the axes xy, xz and yz. */
const NEVER = /^(?:d[a-zA-Z]|[IVX]+|[x-z]{2,3}|[X-Z]{2,3}|th|st|nd|rd|if|in|is|to|of|on|or|as|at|by|be|we|it|an)$/;
/** Names known by a word of the text: homologies, and functions of algebra. */
const KNOWN = { HH: /^hochschild$/, HP: /^periodic$/, HC: /^cyclic$/, HF: /^floer$/, IH: /^intersection$/, CH: /^chow$/, SH: /^symplectic$/, QH: /^quantum$/, PH: /^(?:primitive|persistent|persistence)$/, DR: /^rham$/, FT: /^fourier$/, rk: /^ranks?$/, ch: /^chern$/ };
/** Groups of matrices. */
const GROUPS = /^(?:SU|SO|SL|GL|Sp|SE|PSL|PGL|PSU|USp|OSp)$/;
/** Letters of one family of indices: p_{kln}, T_{kq}. */
const PLACES = /^(?:[a-d]+|[i-nq]+|[p-s]+|[u-z]+)$/i;
/** First parts of words that are no words by themselves, photo-detector and non-local. */
const PREFIX = /^(?:anti|auto|bi|bio|co|counter|cross|de|dis|down|electro|ex|extra|geo|hydro|hyper|in|infra|inter|intra|iso|macro|magneto|mega|meta|micro|mis|mono|multi|nano|non|off|on|out|over|para|per|photo|poly|post|pre|pro|proto|pseudo|quasi|radio|re|semi|spectro|stereo|sub|super|supra|tele|thermo|trans|tri|ultra|un|under|uni|up)$/;
const SMALL = /^(?:the|and|for|are|was|with|that|this|from|has|have|its|not|but|can|let|then|thus|where|when|which|all|any|each|our|one|two|than|into|over|under|also|both|such|these|those|there|here|will|may|see|fig|eq|via)$/i;
const count = (map, name) => map.set(name, (map.get(name) || 0) + 1);

/** {{ab}} is {ab}. */
const inOneBrace = (text) => text.replace(/\{\s*\{([^{}]*)\}\s*\}/g, '{$1}');
/** Whether what comes next is a later part of an index, the DT of d_{q,DT}, or one in brackets, \rho^{(DE)}, or behind a number, the j of \beta_{0j}. */
const isInIndex = (before) => /[_^]\s*\{(?:[^{}]*,|\s*\(|\s*\d+)\s*$/.test(before);
/** What an x stands for in the short form of a word: tx of a transaction, rx of a receiver. A transmission stands beside t times x as well. */
const WITH_X = { tx: /^trans(?:action|mitter)/, rx: /^receiver/ };
/** Text whose letters with a TeX accent are letters again: Fr\'echet is one word. */
const withoutAccents = (text) => text.replace(/\\(?:['`^"~=.]\s*|[cvuHk](?:\s+|(?=\{)))(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, (_, one, other) => one || other);

/** The letters of formulas as they stand there: how often each run, below or above something, with an argument; the letters by themselves, and those of them that are indices. */
function runsIn(bare) {
  const [runs, below, called, siblings, scripted] = [new Map(), new Map(), new Map(), new Map(), new Map()];
  const [alone, counts, single] = [new Set(), new Set(), new Map()];
  for (const m of bare.matchAll(/([_^]\s*(?:\{\s*)?)?(?<![A-Za-z])([A-Za-z]+)/g)) {
    const [whole, sign, run] = m;
    // of x_abc only the a stands below, and what begins there is no name: k_BT
    if (sign && !sign.includes('{') && run.length > 1) { alone.add(run[0]); counts.add(run[0]); if (run.length === 2) alone.add(run[1]); continue; }
    // 3D and 2D say nothing of a D
    if (run === 'D' && /[1-4]\s*$/.test(bare.slice(Math.max(0, m.index - 2), m.index))) continue;
    const isPart = !sign && isInIndex(bare.slice(Math.max(0, m.index - 30), m.index));
    if (run.length === 1) {
      alone.add(run);
      if (sign || isPart) { counts.add(run); const of = /([A-Za-z])\s*$/.exec(bare.slice(Math.max(0, m.index - 4), m.index))?.[1] || ''; single.set(of, (single.get(of) || new Set()).add(run)); }
      continue;
    }
    const behind = bare.slice(m.index + whole.length, m.index + whole.length + 9);
    if (/^\s*(?:[([]|:(?!=))/.test(behind)) count(called, run); // rk(M), and the map rk: X → C
    if (!sign && /^\s*[_^]/.test(behind)) count(scripted, run);
    count(runs, run);
    if (isPart && /^\s*(?:[,}]|\)\s*\})/.test(behind)) { count(below, run); continue; }
    const before = bare.slice(Math.max(0, m.index - 4), m.index);
    if (!sign || !/^\s*[,}]/.test(behind) || (sign[0] === '^' && /(?:^|[^A-Za-z\\])e\s*$|[\d})]\s*$/.test(before))) continue;
    count(below, run);
    const base = /([A-Za-z])\s*$/.exec(before)?.[1];
    if (base) siblings.set(base, (siblings.get(base) || new Set()).add(run));
  }
  return { runs, below, called, siblings, scripted, alone, counts, single };
}

/** Whether three letters stand in their order among the first five of a word, and begin it: qip of quipping. */
function beginsThrough(word, run) {
  let at = -1;
  for (const c of run) { at = word.indexOf(c, at + 1); if (at < 0 || at > 4) return false; }
  return word[0] === run[0];
}

/** Whether letters are the first ones of the parts of a word: nl of nonlocal, pd of photodetector. */
function beginsParts(word, run, words) {
  if (word.length < 7 || run.length !== 2 || word[0] !== run[0]) return false;
  for (let k = 2; k <= word.length - 4; k++) if (word[k] === run[1] && (PREFIX.test(word.slice(0, k)) || (k > 3 && words.has(word.slice(0, k)) && words.has(word.slice(k))))) return true;
  return false;
}

/** Letters the paper has as a constant, or lets run to infinity. */
function constantsIn(source, parts) {
  const found = new Set([...parts.matchAll(/(?<![A-Za-z\\])([A-Za-z])\s*(?:\\to|\\rightarrow|\\longrightarrow)\s*\+?\s*\\infty/g)].map((m) => m[1]));
  for (const file of source.own()) for (const [, one, other] of source.plainLines(file).join('\n').matchAll(/\bconstants?\s+(?:\$|\\\()\s*([A-Za-z])(?![A-Za-z])|(?:\$|\\\()\s*([A-Za-z])\s*(?:>\s*0\s*)?(?:\$|\\\))\s+(?:is|be|denotes?|are)\s+(?:an?\s+|the\s+|some\s+)?(?:\w+\s+){0,2}constant/g)) found.add(one || other);
  return found;
}

/** The sentences of a text: the runs of letters in the formulas of each, below something or not, and its words, null where a sign parts them. */
function sentencesIn(text) {
  const all = [];
  for (const sentence of text.split(/(?<=[.!?])\s+(?=[A-Z\u0001\\])|\n\s*\n/)) {
    const [below, line, words] = [new Set(), new Set(), []];
    const capitals = new Set();
    for (const [, formula] of sentence.matchAll(/\u0001([^\u0002]*)\u0002/g)) {
      const bare = inOneBrace(formula).replace(SET, ' ').replace(/\\[A-Za-z@]+/g, ' ');
      for (const m of bare.matchAll(/([_^]\s*\{\s*)?(?<![A-Za-z])([A-Za-z]{2,4})(?![A-Za-z])/g)) (m[1] || isInIndex(bare.slice(Math.max(0, m.index - 30), m.index)) ? below : line).add(m[2]);
    }
    for (const [w] of sentence.replace(/\u0001[^\u0002]*\u0002/g, ' . ').replace(/\\[A-Za-z@]+/g, ' ').matchAll(/\p{L}+|[^\p{L}\s~{}-]/gu)) { words.push(/^\p{L}/u.test(w) ? w.toLowerCase() : null); if (/^\p{Lu}\p{Ll}{4}/u.test(w)) capitals.add(w.toLowerCase()); }
    all.push({ below, line, words, capitals });
  }
  return all;
}

/** { names: Map from each name to what shows it, below: Set of those that are one only as an index }. */
function namesIn(source) {
  const names = new Map();
  const onlyBelow = new Map();
  /** `place`: false for a name everywhere, 'index' for one only there, 'words' for one also where it has an index or an argument of its own. */
  const add = (name, why, place = false) => { if (!place) onlyBelow.delete(name); else if (!names.has(name) || (place === 'words' && onlyBelow.has(name))) onlyBelow.set(name, place); if (!names.has(name)) names.set(name, why); };
  const found = { names, below: onlyBelow };
  const parts = [...source.partsInFormulas(false, true)].join('\n');
  const all = [...source.partsInFormulas()].join('\n');
  for (const [, w] of all.matchAll(/(?:^|\n|[$,;&]|\\\()\s*([A-Za-z]{3,})\s*(?:\\gets(?![A-Za-z])|\\leftarrow(?![A-Za-z])|:=|\\coloneqq(?![A-Za-z]))/g)) if (/^[A-Za-z][a-z]{2,}$/.test(w) && /[aeiouy]/i.test(w)) add(w, 'given');
  const kinds = new Set(all.match(/(?<![A-Za-z\\{])[TF][PN]R?(?![A-Za-z])|(?<=\{\s*)[TF][PN]R?(?=\s*\}|\s*[-+])/g) || []);
  if (kinds.size > 1 && [...kinds].some((k) => k[1] === 'P')) for (const k of kinds) add(k, 'kinds');
  // Grain~Market, and a sentence typed in a formula: $the\;first\;mill\;of\;all$
  const GAP = String.raw`(?:\\[;,: ]|~|\\q?quad(?![A-Za-z]))`;
  for (const [line] of parts.matchAll(new RegExp(String.raw`(?<![A-Za-z\\])[A-Za-z]{2,}(?:\s*${GAP}+\s*[A-Za-z]{2,}(?![A-Za-z]))+`, 'g'))) {
    const typed = line.replace(/\\[A-Za-z]+/g, ' ').match(/[A-Za-z]+/g);
    if (typed.filter((w) => w.length > 2).length > 2 || (typed.length === 2 && typed.every((w) => /^[A-Z][a-z]{2,}$/.test(w)))) for (const w of typed) if (w.length > 2) add(w, 'given');
  }
  // the letters of the formulas as they stand, with those of the commands used there
  const used = new Set([...parts.matchAll(/\\([A-Za-z]+)/g)].map((m) => m[1]));
  const bodies = [...source.definitions()].filter(([name]) => used.has(name)).map(([, { body }]) => body || '').filter((body) => body.length < 200);
  const typed = [parts, ...bodies].join('\n');
  const { runs, below, called, siblings, scripted, alone, counts, single } = runsIn(inOneBrace(typed).replace(SET, ' ').replace(/\\[A-Za-z@]+|\\./g, ' '));
  const short = [...runs.keys()].filter((run) => run.length > 1 && run.length < 6 && !NEVER.test(run));
  if (!short.length) return found;
  const isPair = (run) => runs.has(run) && !NEVER.test(run) && run.length < 6;
  const calls = new Set([...called].filter(([run, n]) => 2 * n >= runs.get(run)).map(([run]) => run));
  const apart = (run) => new Set([...run].filter((c) => alone.has(c))).size;
  const isCounted = (run) => [...run].some((c) => counts.has(c));
  const follows = (run) => [...run].every((c, i) => !i || c.charCodeAt() - run.charCodeAt(i - 1) === 1) || new Set(run).size < run.length;
  // \phi_{GR}: a name there, and on the line only where G and R are nothing by themselves
  const fixed = constantsIn(source, parts);
  const addBelow = (run, why) => { if (run.length !== 2 || below.get(run) === runs.get(run) || ![...run].some((c) => fixed.has(c) && alone.has(c))) add(run, why, apart(run) > 0 && 'index'); };
  const upright = new Set([...typed.matchAll(/(?:\\(?:text|textrm|textnormal|mathrm|operatorname)\*?\s*\{|\{\s*\\rm(?![A-Za-z]))\s*([A-Za-z]{2,})\s*\}/g)].map((m) => m[1]));
  // Hg with g ∈ G and H in one formula is a coset, whatever Hg is elsewhere
  const formulas = [...source.partsInFormulas(false)].map((part) => part.replace(SET, ' ').replace(/\\[A-Za-z@]+|\\./g, ' '));
  /** The runs that stand in one formula with a letter of theirs. */
  const besideLetters = new Set();
  for (const part of formulas) {
    const own = new Set(part.match(/[A-Za-z]+/g));
    for (const run of own) if ([...run].some((c) => own.has(c))) besideLetters.add(run);
  }
  const isBesideItsLetters = (run) => besideLetters.has(run);
  // an index of two capitals that never stand side by side as factors, nor both by themselves below one letter: the points of F_{AB} beside F_A and F_B
  const isIndexOfCapitals = (run) => /^[A-Z]{2}$/.test(run) && run[0] !== run[1] && 3 * (below.get(run) || 0) > 2 * runs.get(run) && ![...single.values()].some((own) => [...run].every((c) => own.has(c))) && !runs.has(run[1] + run[0]) && !formulas.some((part) => new RegExp(`(?<![A-Za-z])(?:${run[0]}\\s+${run[1]}|${run[1]}\\s+${run[0]})(?![A-Za-z])`).test(part));
  const words = source.words();
  const texts = source.own().filter((file) => !/\.(?:sty|cls|bst|bbl|def|cfg|clo)$/i.test(source.files[file] || '')).map((file) => source.plainLines(file).join('\n').replace(/\\begin\s*\{thebibliography\}.*/s, '')).map(withoutAccents);
  const initials = (list, run) => list.length === run.length && list.every((w, i) => w.length > 1 && w[0].toLowerCase() === run[i].toLowerCase());
  const isOf = (text, run) => initials((text.match(/\p{L}+/gu) || []).slice(-run.length), run);
  // "the Grain number (Gr)"
  const beginsLast = (list, run) => /^[A-Z][a-z]$/.test(run) && (list.match(/\p{L}+/gu) || []).slice(-3).some((w) => w.length > 4 && w.toLowerCase().startsWith(run.toLowerCase()));
  // formulas that are such a run and nothing else
  const solo = new Set([...parts.matchAll(/(?:\$|\\\()\s*(?:\\%\s*)?(?:\\(?:mathrm|text|mathit)\s*\{\s*)?([A-Za-z]{2,5})\s*\}?\s*(?:\$|\\\))/g)].map((m) => m[1]));
  /** Whether all of a value are names in an upright face, or commands that write one, whatever they have below and above. */
  const isOfNames = (value) => {
    const isUpright = (body) => /^\s*(?:\\ensuremath\s*)?\{*\s*\\(?:mathrm|text|textrm|operatorname|rm|mathsf|textsc)\*?(?![A-Za-z])\s*\{?\s*[A-Za-z]{2,}/.test(body);
    const definitions = new Map(source.definitions());
    const bare = value.replace(/[_^]\s*(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\?[A-Za-z0-9]+)/g, ' ');
    const named = bare.replace(/\\(?:mathrm|text|textrm|operatorname|mathsf)\*?\s*\{\s*[A-Za-z]{2,}\s*\}/g, '@').replace(/\\([A-Za-z]+)/g, (all, name) => (isUpright(definitions.get(name)?.body || '') || texts.some((text) => new RegExp(`\\\\DeclareMathOperator\\*?\\s*\\{?\\s*\\\\${name}(?![A-Za-z])`).test(text)) ? '@' : all));
    return /@/.test(named) && /^[\s@+\-(){},.\/]*$/.test(named);
  };
  const isAlwaysSolo = (run) => runs.get(run) === [...parts.matchAll(new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))`, 'g'))].length;
  const inText = new Map();
  // "solar wind" again and again
  const pairs = new Map();
  const startsPair = (list, run) => list.some((_, i) => i + run.length <= list.length && list.slice(i, i + run.length).every((w, k) => w.length > 2 && !SMALL.test(w) && w[0].toLowerCase() === run[k].toLowerCase()));
  const sentences = [];
  // "the round key $RK_r$", the words right before it; not the tangent groupoid $TG_x$, where T is what makes one of G
  const MAKES = /(?:^|\P{L})(?:co)?(?:tangent|loop|path|free|sphere|unit|cone|classifying|suspension|jet|frame|cosphere|iterated|based)[\s~-]+\p{L}+[\s~,-]*$/iu;
  const isRightBehind = (run, sign, formula, list) => !sign && scripted.has(run) && /^[$\\(\s{]*$/.test(formula.slice(0, formula.indexOf(run))) && isOf(list || '', run) && !MAKES.test(list || '');
  for (const text of texts) {
    // "dark energy ($DE$)", "$TD$ (time delay)"; "dark energy (DE)" tells of the words alone
    const addCalled = (run, isTyped) => add(run, 'called', !isTyped && !solo.has(run) && run.length === 2 && apart(run) > (below.has(run) ? 0 : 1) && 'words');
    for (const [whole, list, run] of text.matchAll(/((?:\p{L}+[\s~-]+){1,6})\(\s*(?:\\\w+\s*\{\s*)?(?:\$|\\\()?\s*(?:\\\w+\s*\{\s*)?([A-Za-z]{2,5})\s*\}*\s*(?:\$|\\\))?\s*\}?s?\s*[),;:=]/gu)) if (isPair(run) && (isOf(list, run) || beginsLast(list, run))) addCalled(run, /\$|\\\(/.test(whole.slice(list.length)));
    for (const [whole, run, list] of text.matchAll(/(?<![A-Za-z\\])([A-Za-z]{2,5})\}?\$?\s*\(\s*(?:the\s+)?((?:\p{L}+[\s~-]+){1,5}\p{L}+)/gu)) if (isPair(run) && isOf(list.split(/[\s~-]+/).slice(0, run.length).join(' '), run)) addCalled(run, whole.includes('$'));
    const prose = text.replace(/\\(?:emph|textit|textbf|textsl)\s*\{/g, '').replace(MATH, (m) => (m.length < 400 ? ` \u0001${m}\u0002 ` : ' ')).replace(CALLS, ' ');
    // "the dark energy density $\rho_{DE}$", "$\omega_{CS}$ is the cold stone form" and "the average $Z_{av}$"
    for (const [, list, formula, behind = ''] of prose.matchAll(/((?:\p{L}+[\s~,-]+){1,6})?\u0001([^\u0002]*)\u0002(?=(?:\s*((?:\p{L}+[\s~-]+){1,7}\p{L}+))?)/gu)) {
      if (formula.length > 60) continue;
      for (const [, sign, run] of inOneBrace(formula).replace(/\\[A-Za-z@]+/g, ' ').matchAll(/([_^]\s*\{\s*)?(?<![A-Za-z])([A-Za-z]{2,4})(?![A-Za-z])/g)) {
        // "denote by $BC(X)$ the bright-coal space", "the Hall homology $HH_*(A)$": the very words beside it, for letters that follow each other or are twice the same
        if (isPair(run) && !names.has(run) && !sign && /^[A-Z]{2,3}$/.test(run) && (calls.has(run) || scripted.has(run)) && /^[$\\(\s{]*$/.test(formula.slice(0, formula.indexOf(run))) && !MAKES.test(list || '') && (isOf(list || '', run) || (/\b(?:by|let|write|set|define)\s*$/i.test(list || '') && isOf(((/^(?:denotes?\s+|be\s+|for\s+)?(?:the|an?|its)\s+(.*)/s.exec(behind)?.[1] || '').match(/\p{L}+/gu) || []).slice(0, run.length).join(' '), run)))) { add(run, 'called'); continue; }
        if (!isPair(run) || (follows(run) && !(sign && isIndexOfCapitals(run))) || (apart(run) === run.length && !(sign && below.has(run)) && !calls.has(run) && !isRightBehind(run, sign, formula, list) && !(!sign && scripted.has(run) && /^(?:denotes?|represents?|stands? for)\s/.test(behind)))) continue;
        const before = (list || '').replace(/\s+(?:is|be|as)[\s~]*$/, '').match(/\p{L}+/gu) || [];
        const after = (/^(?:(?:denotes?|represents?|stands? for)\s+(?:(?:the|an?|its)\s+)?|(?:(?:is|are|be)\s+)?(?:the|an?|its)\s+)(.*)/s.exec(behind)?.[1].match(/\p{L}+/gu) || []).slice(0, run.length + 2);
        if (startsPair(before.slice(before.findLastIndex((w) => w.length < 3 || SMALL.test(w)) + 1), run) || startsPair(after, run)) { if (sign) addBelow(run, 'called'); else add(run, 'called'); }
        // no "time $x_{ti}$", but "their average $Z_{av}$", "$Y_{sm}$ is the smooth half", "let $C^{CL}$ be a Clay tile"
        else if (sign && below.get(run) === runs.get(run) && /^(?:[a-z]{2,3}|[A-Z]{2})$/.test(run) && !PLACES.test(run) && !/^(?:[ijkt][a-z]|[a-z][ijkt])$/.test(run) && ![...below.keys()].some((o) => o !== run && !names.has(o) && (o.length === 2 || (o.length === 3 && !/^(?:max|min|inf|sup|eff|tot|ext|int|ref|out)$/.test(o))) && [...o].some((c) => run.includes(c))) && [before.at(-1), (/^(?:(?:is|are|be|denotes?)\s+)?(?:the|an?|its)\s+(\p{L}+)/u.exec(behind) || [])[1]].some((w) => w?.length > 4 && w.toLowerCase().startsWith(run.toLowerCase()) && (/^[a-z]/.test(run) || /^\p{Lu}/u.test(w)))) addBelow(run, 'called');
        // "the quipping weight" has W_{qip}
        else if (sign && run.length === 3 && [before.at(-1), before.at(-2)].some((w) => w?.length > 5 && beginsThrough(w.toLowerCase(), run)) && !follows(run) && ![...below.keys()].some((o) => o !== run && o.length < 4 && [...o].some((c) => run.includes(c)))) addBelow(run, 'called');
        else if (sign && [before.at(-1), before.at(-2)].some((w) => w?.length > 4 && w.toLowerCase().startsWith(run.toLowerCase())) && !isCounted(run)) addBelow(run, 'called');
      }
    }
    const own = sentencesIn(prose);
    sentences.push(...own, { below: new Set(), line: new Set(), words: [null], capitals: new Set() });
    for (const s of own) s.words.forEach((w, i) => { const last = s.words[i - 1]; if (w && last && w.length > 2 && last.length > 2 && !SMALL.test(w) && !SMALL.test(last)) count(pairs, `${last} ${w}`); });
    for (const [run] of prose.replace(/\u0001[^\u0002]*\u0002|\\[A-Za-z@]+/g, ' ').matchAll(/(?<![A-Za-z_^{\\])[A-Z][A-Za-z]{0,3}[A-Z](?=s?(?![A-Za-z}]))/g)) count(inText, run);
  }
  const often = new Set([...pairs].filter(([pair, n]) => n > 4 && pair.split(' ').every((w) => w.length > 3)).map(([pair]) => pair.replace(/(\p{L})\p{L}* (\p{L})\p{L}*/u, '$1$2')));
  const isOnGroups = [...words.keys()].some((w) => /^(?:groups?|gauge|algebra|symmetry)$/.test(w));
  const isOnKeys = ['encryption', 'ciphertext', 'ciphertexts', 'decryption'].some((w) => words.has(w)) && ['key', 'keys'].some((w) => words.has(w));
  // what the words of the same sentence and of those beside it say: "the public key … $pk$", "nonlocal … $f_{nl}$"
  const defined = new Set();
  const NUMBER_OF = String.raw`(?:denotes?|represents?|stands? for|is|be)\s+(?:the\s+|an?\s+)?(?:\w+\s+){0,3}(?:number|numbers|size|rate|length|ratio|score|cost|loss|error|duration|depth|width|count)\b`;
  for (const text of texts) for (const [, run] of text.matchAll(new RegExp(String.raw`(?:\$|\\\()\s*([A-Z]{2,4})\s*(?:\$|\\\))\s*${NUMBER_OF}`, 'g'))) defined.add(run);
  for (const text of texts) {
    // "consists of $NB$ blocks", and "(T=12, NB=3)" outside of a formula
    for (const [, run, noun] of text.matchAll(/(?:\$|\\\()\s*(N[A-Z])\s*(?:\$|\\\))[\s~]+(?:\p{Ll}+[\s~-]+)?(\p{L})\p{L}{2,}s(?!\p{L})/gu)) if (noun.toUpperCase() === run[1]) defined.add(run);
    const words = text.replace(MATH, ' ');
    for (const [, run] of words.matchAll(/(?<![A-Za-z$\\_^{])([A-Z]{2,4})\s*=\s*\d/g)) if (solo.has(run)) defined.add(run);
    // "the correlation coefficient \text{\( CC \)}": all that the paper has of it stands by itself, behind its words
    for (const [, list, run] of text.matchAll(/((?:\p{L}+[\s~-]+){1,4})\(?(?:\\text\s*\{\s*)?(?:\$|\\\()\s*([A-Z]{2,4})\s*(?:\$|\\\))/gu)) if (isPair(run) && isAlwaysSolo(run) && (isOf(list, run) || isOf(list.replace(/\p{L}+[\s~-]+$/u, ''), run)) && !MAKES.test(list)) add(run, 'called');
    // "the Grain number \(Gr\)"
    for (const [, list, run] of text.matchAll(/((?:\p{L}+[\s~-]+){1,3})(?:\$|\\\()\s*([A-Z][a-z])\s*(?:\$|\\\))/gu)) if (isPair(run) && beginsLast(list, run)) add(run, 'called');
  }
  // "the $kb$-band", and ks that is taken from it: $kb-ks$
  const isLikeIt = (run, o) => o.length === run.length && [...o].filter((c, i) => c !== run[i]).length === 1;
  const bands = new Set();
  for (const text of texts) for (const [, run] of text.matchAll(/(?:\$|\\\()\s*([A-Za-z]{2,3})\s*(?:\$|\\\))[\s~]*-{1,2}[\s~]*(?:bands?|filters?|channels?|magnitudes?|mag)(?!\p{L})/gu)) if (isPair(run) && !follows(run)) bands.add(run);
  // a table of definitions, "$au$ & Upper board of …" and "$ao$ & …", where u and o are nothing by themselves
  const rows = new Set();
  for (const text of texts) for (const [, run] of text.matchAll(/(?:\\\\(?:\[[^\]]*\])?|\\[a-z]+(?:\{[^{}]*\})?|\n)\s*(?:\$|\\\()\s*([a-z]{2,3})\s*(?:\$|\\\))\s*&\s*\p{Lu}\p{L}+(?:[\s-]+\p{L}+){2,}/gu)) if (isPair(run) && !follows(run)) rows.add(run);
  for (const run of rows) if ([...rows].some((o) => isLikeIt(run, o) && [...run].every((c, i) => c === o[i] || (!alone.has(c) && !alone.has(o[i]))))) bands.add(run);
  for (const run of [...bands]) for (const o of runs.keys()) if (isPair(o) && isLikeIt(run, o) && [...parts.matchAll(new RegExp(`(?<![A-Za-z\\\\])(?:${run}\\s*[-/]\\s*${o}|${o}\\s*[-/]\\s*${run})(?![A-Za-z])`, 'g'))].length) bands.add(o);
  for (const run of bands) add(run, 'given');
  // UL_{\rm old} = \ERR - \ERR: a value of names alone
  for (const [, run, value] of parts.matchAll(/(?:\}|\$|\\\[|\\\(|&|\\\\)\s*([A-Z]{2,4})\s*_\s*\{?\s*\\(?:rm|mathrm|text|textrm)(?![A-Za-z])\s*\{?[\sA-Za-z-]{2,}\}*\s*&?\s*:?=\s*&?([^=&]{3,}?)(?:,?\s*(?:\\label\s*\{[^{}]*\}\s*)?(?:\\end\s*\{|\$|\\\]|\\\)|\\\\))/g)) if (isPair(run) && isOfNames(value)) add(run, 'given');
  // $dk1$, which is all of a formula: behind letters on the line no number is a factor
  const withDigits = [...parts.matchAll(/(?:\$|\\\()\s*([A-Za-z]{2,4}\d{1,2})\s*(?:\$|\\\))/g)].map((m) => m[1]);
  for (const run of new Set(withDigits)) if (withDigits.filter((o) => o === run).length > 1 || [...texts].some((text) => new RegExp(`(?:\\\\\\\\|\\\\[a-z]+|\\n)\\s*(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))\\s*&\\s*\\p{Lu}\\p{L}+`, 'u').test(text))) add(run, 'given');
  // \newcommand{\PB}{PB}: what the author has a command for is one thing. In an upright face it is one there, and typed without the command in an index
  for (const [name, { body, count: holes }] of source.definitions()) {
    if (!used.has(name)) continue;
    const [, faces, run] = /^((?:[\s{]|\\(?:ensuremath|mathrm|text|textrm|operatorname|rm|mathit|mathsf|mathop|opname)\*?(?![A-Za-z]))*)([A-Za-z]{2,5})[}\s]*(?:\\(?:no)?limits)?[}\s]*$/.exec(holes ? '' : body || '') || [];
    if (run && isPair(run) && !/\\/.test(faces)) add(run, 'given');
    else if (run && isPair(run) && below.has(run)) addBelow(run, 'set');
    const own = /^[{\s]*([A-Za-z]{2,5})\}?\s*(?:_\s*\{?\s*#1[}\s]*|\(\s*#1\s*\)[}\s]*)$/.exec(holes === 1 ? body || '' : '')?.[1];
    if (own && isPair(own) && own.toLowerCase() === name.toLowerCase()) add(own, 'given', apart(own) > 0 && new RegExp(`(?<![A-Za-z\\\\])${own}(?![A-Za-z])`).test(parts) && 'words'); // {id}_{#1} has it in a group of its own
  }
  if (/\\(?:stackrel|overset|mathrel)\s*\{[^{}]*(?<![A-Za-z])iid(?![A-Za-z])/.test(parts)) add('iid', 'set');
  for (const run of runs.keys()) {
    // HP_*(A) beside "periodic", rk(M) beside "rank"
    if (KNOWN[run] && (calls.has(run) || (scripted.has(run) && /^[A-Z]/.test(run))) && [...words.keys()].some((w) => KNOWN[run].test(w))) add(run, 'called', apart(run) > 0 && 'words');
    // PG(2, q), the plane over a field of q
    if (/^[PA]G$/.test(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*\\}?\\s*\\(\\s*(?:\\d|[nkdrm])\\s*,\\s*(?:q|p|\\d)(?![A-Za-z])`).test(typed)) add(run, 'group', apart(run) > 0 && 'words');
    // CAlg, of algebras
    const tail = /^[A-Z]{1,2}([A-Z][a-z]{2,})$/.exec(run)?.[1].toLowerCase();
    if (tail && [...words.keys()].some((w) => w.length > 5 && w.startsWith(tail)) && runs.get(run) > 2) add(run, 'called');
    // the calculus $LK$: always all of a formula, and K stands nowhere by itself. In TM and BG it does: something is made of it
    if (/^[A-Z]{2}$/.test(run) && isPair(run) && !follows(run) && runs.get(run) > 2 && !below.has(run) && alone.has(run[0]) && !alone.has(run[1]) && isAlwaysSolo(run) && ![...runs.keys()].some((o) => o !== run && o.includes(run[1]))) add(run, 'key');
  }
  // "denote by $ABS$ the function", "by $AG_i$ the version of $G_i$": nobody names a product so, but a bundle, a space or an edge of letters each with its own meaning
  for (const text of texts) for (const [, run, index, words] of text.matchAll(/\b[Dd]enoted?\s+by\s+(?:\$|\\\()\s*([A-Z]{2,4})\s*(_\s*\{?\s*[\w,]+\s*\}?)?\s*(?:\$|\\\))\s+(?:the|an?)\s+((?:[\p{L}-]+\s+){1,3})/gu)) {
    if (!isPair(run) || follows(run) || (run.length === 2 && (!index || /^[TBELPSCDKM]/.test(run))) || /^[A-F]+$/.test(run) || /\b(?:tangent|cotangent|normal|vector|classifying|bundle|space|segment|edge|line|arc|path|product|triangle|angle|side|composition|composite|group|algebra|matrix|set)/i.test(words)) continue;
    add(run, 'called', run.length === 2 && 'words');
  }
  // B_{cc}, of which the c is nowhere else: no index runs over it, as over i in R_{ii}
  for (const run of below.keys()) if (/^([a-hloqrsvw])\1$/.test(run) && below.get(run) > 4 && below.get(run) === runs.get(run) && !alone.has(run[0]) && ![...runs.keys()].some((o) => o !== run && o.length < 4 && o.includes(run[0]))) add(run, 'label', 'index');
  const near = new Map();
  const marked = new Set();
  const counted = new Map();
  for (const s of sentences) for (const w of s.words) if (w) count(counted, w);
  sentences.forEach((s, at) => {
    if (!s.below.size && !s.line.size) return;
    const wordsOf = (all) => all.flatMap((n) => [null, ...(sentences[n]?.words || [])]);
    const around = wordsOf([at - 1, at, at + 1]);
    const further = wordsOf([at - 2, at + 2]);
    const isProper = (w) => [at - 1, at, at + 1].some((n) => sentences[n]?.capitals.has(w));
    for (const run of new Set([...s.below, ...s.line])) {
      if (!isPair(run) || run.length > 3 || names.has(run) || (follows(run) && !(s.below.has(run) && isIndexOfCapitals(run)))) continue;
      const small = run.toLowerCase();
      const said = new Set();
      around.forEach((w, i) => {
        if (!w) return;
        const list = around.slice(i, i + run.length);
        if (list.length === run.length && list.every((y, k) => y && y.length > 2 && y[0] === small[k] && !SMALL.test(y))) said.add(list.join(' '));
        if (beginsParts(w, small, words) || (s.below.has(run) && w.length > 5 && /^[A-Za-z][a-z]+$/.test(run) && w.startsWith(small))) said.add(w);
      });
      // "the critical length" and one sentence later L_{cr}
      if (s.below.has(run) && /^[a-z]{2,3}$/.test(run)) for (const w of further) if (w && w.length > 5 && w.startsWith(small) && (counted.get(w) || 0) > 2) said.add(w);
      // Fr(X, Y) of Frechet, and tx_1 of a transaction
      if (!s.below.has(run) && (calls.has(run) || scripted.has(run))) for (const w of around) if (w && !isBesideItsLetters(run) && (WITH_X[small]?.test(w) || (/^[A-Z][a-z]$/.test(run) && w.startsWith(small) && isProper(w)))) { said.add(w); marked.add(run); }
      if (s.below.has(run) && WITH_X[small]) for (const w of around) if (w && WITH_X[small].test(w)) said.add(w);
      if (!near.has(run)) near.set(run, new Map());
      for (const phrase of said) count(near.get(run), phrase);
    }
  });
  const totalOf = (phrase) => pairs.get(phrase) || Math.max(words.get(phrase) || 0, counted.get(phrase) || 0);
  const isValue = (run) => new RegExp(`(?<![A-Za-z_^{\\\\])${run}\\s*(?:=|\\\\approx|\\\\simeq|\\\\sim)\\s*\\d`).test(typed);
  if (isOnKeys) for (const run of runs.keys()) if (/^(?:pk|sk|ek|dk|vk|mpk|msk)$/.test(run)) add(run, 'key');
  const toldBy = (run) => [...pairs].filter(([pair, n]) => n > 1 && pair.split(' ').every((w) => w.length > 2) && initials(pair.split(' '), run));
  // "each region $j$", "at time $t$"
  const isTold = (run) => texts.some((text) => new RegExp(`\\b(?:each|every|any|all|per|at|for|in|of)\\s+(?:the\\s+)?\\p{Ll}{3,}\\s+(?:\\$|\\\\\\()\\s*[${run}]\\s*(?:\\$|\\\\\\)|\\\\in(?![A-Za-z])|=)`, 'u').test(text));
  const isUprightSomewhere = (run) => upright.has(run) || new RegExp(`\\\\(?:mathrm|text|textrm|operatorname|mathsf)\\*?\\s*\\{\\s*${run}\\s*\\}|\\\\rm\\s+${run}(?![A-Za-z])`).test(typed);
  for (const run of short) {
    if ((inText.get(run) || 0) > 1 && apart(run) < run.length) add(run, 'prose', run.length === 2 && apart(run) > 0 && below.has(run) && 'words');
    if (/^[A-Z]{2,4}$/.test(run) && inText.has(run) && isAlwaysSolo(run)) add(run, 'prose');
    if (run.length > 1 && below.has(run) && (inText.get(run) || 0) > 2) addBelow(run, 'prose');
    // $KA < 2$, upright elsewhere and in the text again and again
    if (/^[A-Z]{2,4}$/.test(run) && upright.has(run) && (inText.get(run) || 0) > 2 && !isBesideItsLetters(run)) add(run, 'prose');
    if (/^[A-Z][a-z]$/.test(run) && upright.has(run) && (apart(run) < 2 || !isBesideItsLetters(run))) add(run, 'set');
    // Re(z), typed so beside an \Im
    if (/^(Re|Im)$/.test(run) && calls.has(run) && (['Re', 'Im'].some((w) => w !== run && (upright.has(w) || calls.has(w))))) add(run, 'set');
    if (GROUPS.test(run) && calls.has(run) && isOnGroups) add(run, 'group');
    // SU(3) and SL(n, \RR) tell it by what they hold
    else if (GROUPS.test(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*\\}?\\s*\\(\\s*(?:[2-9]|1\\d|[nNdD](?:_\\{?\\w\\}?)?)\\s*(?:,[^()]{1,16})?\\)`).test(typed)) add(run, 'group', apart(run) > 0 && 'words');
    // ABS(x), again and again, some of whose letters is nowhere else
    if (/^[A-Z]{3,5}$/.test(run) && runs.get(run) > 2 && !follows(run) && apart(run) < run.length - 1) add(run, 'key');
    if (isOnKeys && /^(?:ct|crs)$/.test(run) && apart(run) < 2) add(run, 'key');
    // $pk = (a, b)$: no product is a pair
    if (/^[a-z]{2,3}$/.test(run) && !follows(run) && new RegExp(`(?:^|\\n|[$,;&(])\\s*${run}\\s*(?::?=|\\\\gets|\\\\leftarrow)\\s*(?:\\\\left)?\\([^()=]*,[^()=]*\\)\\s*(?:$|[$.,;\\n\\\\])`).test(parts) && apart(run) < run.length) add(run, 'given');
    // \rho_{DE} and P_{DE} beside "dark energy", though D and E follow each other
    if (/^[A-Z]{2}$/.test(run) && run[0] !== run[1] && below.get(run) === runs.get(run) && apart(run) === 0 && [...pairs].some(([pair, n]) => n > 1 && initials(pair.split(' '), run)) && !short.some((o) => o !== run && below.has(o) && [...o].some((c) => run.includes(c)))) add(run, 'called');
    // the same where D(z) and E(z) stand on the line: two words told again and again, or a second index with one of them, \rho_{DM} of dark matter
    if (isIndexOfCapitals(run) && !names.has(run)) {
      const own = toldBy(run);
      const isOneOfTwo = short.some((o) => o !== run && isIndexOfCapitals(o) && (o[0] === run[0] || o[1] === run[1]) && toldBy(o).some(([pair]) => own.some(([mine]) => mine !== pair && mine.split(' ').some((w) => pair.split(' ').includes(w)))));
      if (own.length && (isOneOfTwo || own.some(([, n]) => n > 4))) add(run, 'called', 'index');
    }
    // $NB = 3$, and "where $SC$ denotes the number of scales"
    if (/^[A-Z]{2,4}$/.test(run) && new Set(run).size === run.length && !names.has(run) && (defined.has(run) || (apart(run) < run.length && new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*=\\s*\\d[\\d.,]*\\s*(?:\\$|\\\\\\))`).test(parts)))) add(run, 'given');
    // "$\rho_{DE}$ for the density of dark energy"
    if (follows(run) && !names.has(run) && isIndexOfCapitals(run) && [...(near.get(run) || [])].some(([phrase, n]) => phrase.includes(' ') && (n > 1 || totalOf(phrase) > 2) && totalOf(phrase) > 1)) add(run, 'called', 'index');
    if (follows(run)) continue;
    const others = short.filter((o) => o !== run && [...o].some((c) => run.includes(c)));
    const isTurned = others.some((o) => [...run].every((c) => o.includes(c)));
    // n_{sw} and T_{sw} in a paper on the solar wind
    if (run.length === 2 && below.get(run) > 1 && often.has(run.toLowerCase()) && !isTurned && !isCounted(run)) addBelow(run, 'called');
    if (!names.has(run) && !isTurned) {
      const [phrase, n] = [...(near.get(run) || [])].sort((a, b) => b[1] - a[1] || totalOf(b[0]) - totalOf(a[0]))[0] || [];
      // one word is better evidence than the first letters of two, which often stand near by chance
      const isOneWord = !!phrase && !phrase.includes(' ');
      const isShown = phrase && totalOf(phrase) > 1 && (n > 1 || isOneWord || totalOf(phrase) > 2) && (isOneWord || !/^[i-n]{2}$/.test(run));
      if (isShown && below.has(run) && (!isCounted(run) || (/^[A-Z]{2,3}$/.test(run) && totalOf(phrase) > 4) || (isOneWord && run.length === 3 && totalOf(phrase) > 2))) addBelow(run, 'called');
      else if (isShown && !below.has(run) && (marked.has(run) || apart(run) === 0 || (isValue(run) && apart(run) < run.length))) add(run, 'called');
    }
    // C_{mid}: a word that is an index
    if (run.length === 3 && below.has(run) && words.has(run) && !SMALL.test(run) && /[aeiou]/.test(run) && !isTurned && ![...run].every((c) => counts.has(c))) addBelow(run, 'label');
    // T_{HS}, and Z_{av} upright elsewhere, of which one letter is nowhere by itself, and the other counts nothing: Q_{jt} is of the region j at the time t. On the line that proves nothing: 2GM/r, rI and PA^2 are products
    if (run.length === 2 && /^(?:[a-z]{2}|[A-Z]{2})$/.test(run) && below.get(run) > 2 && below.get(run) === runs.get(run) && apart(run) === 1 && !/^[i-np-t]{2}$/i.test(run) && (/^[A-Z]/.test(run) ? toldBy(run).length || (!isCounted(run) && !isTold(run)) : !isCounted(run) && !isTold(run) && isUprightSomewhere(run)) && !others.some((o) => below.has(o) && o.length < 4) && !PLACES.test(run)) addBelow(run, 'label');
    if (apart(run)) continue;
    // p_{kln} and T_{kq} have places, though none of them stands alone
    if (below.has(run) && !others.length && !PLACES.test(run) && (run.length === 2 || /[aeiouy]/i.test(run))) add(run, 'label');
    else if (run.length === 2 && runs.get(run) > 2 && !others.some((o) => o.length > 2 || o.includes(run[1] + run[0]) || o[0] === run[1] || o[1] === run[0]) && /^(?:[a-z]{2}|[A-Z]{2})$/.test(run)) add(run, 'key');
  }
  // of J_V, J_{VA} and J_{AVV} the VA is no name, as its neighbours are none
  for (const own of siblings.values()) for (const run of own) if (/^(?:label|key|prose)$/.test(names.get(run)) && onlyBelow.has(run) && [...own].some((o) => o !== run && !names.has(o) && !((words.get(o.toLowerCase()) || 0) > 2) && [...o].some((c) => run.includes(c)))) { names.delete(run); onlyBelow.delete(run); }
  return found;
}

module.exports = { namesIn };
