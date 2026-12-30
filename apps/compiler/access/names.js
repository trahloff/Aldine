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
/** Letters of one family of indices: p_{kln}, T_{kq}. */
const PLACES = /^(?:[a-d]+|[i-nq]+|[p-s]+|[u-z]+)$/i;
/** First parts of words that are no words by themselves, photo-detector and non-local. */
const PREFIX = /^(?:anti|auto|bi|bio|co|counter|cross|de|dis|down|electro|ex|extra|geo|hydro|hyper|in|infra|inter|intra|iso|macro|magneto|mega|meta|micro|mis|mono|multi|nano|non|off|on|out|over|para|per|photo|poly|post|pre|pro|proto|pseudo|quasi|radio|re|semi|spectro|stereo|sub|super|supra|tele|thermo|trans|tri|ultra|un|under|uni|up)$/;
const SMALL = /^(?:the|and|for|are|was|with|that|this|from|has|have|its|not|but|can|let|then|thus|where|when|which|all|any|each|our|one|two|than|into|over|under|also|both|such|these|those|there|here|will|may|see|fig|eq|via)$/;
const count = (map, name) => map.set(name, (map.get(name) || 0) + 1);

/** The letters of formulas as they stand there: how often each run, below or above something, with an argument; the letters by themselves, and those of them that are indices. */
function runsIn(bare) {
  const [runs, below, called, siblings, scripted] = [new Map(), new Map(), new Map(), new Map(), new Map()];
  const [alone, counts] = [new Set(), new Set()];
  for (const m of bare.matchAll(/([_^]\s*(?:\{\s*)?)?(?<![A-Za-z])([A-Za-z]+)/g)) {
    const [whole, sign, run] = m;
    // of x_abc only the a stands below, and what begins there is no name: k_BT
    if (sign && !sign.includes('{') && run.length > 1) { alone.add(run[0]); counts.add(run[0]); if (run.length === 2) alone.add(run[1]); continue; }
    // 3D and 2D say nothing of a D
    if (run === 'D' && /[1-4]\s*$/.test(bare.slice(Math.max(0, m.index - 2), m.index))) continue;
    if (run.length === 1) { alone.add(run); if (sign) counts.add(run); continue; }
    const behind = bare.slice(m.index + whole.length, m.index + whole.length + 9);
    if (/^\s*[([]/.test(behind)) count(called, run);
    if (!sign && /^\s*[_^]/.test(behind)) count(scripted, run);
    count(runs, run);
    const before = bare.slice(Math.max(0, m.index - 4), m.index);
    if (!sign || !/^\s*\}/.test(behind) || (sign[0] === '^' && /(?:^|[^A-Za-z\\])e\s*$|[\d})]\s*$/.test(before))) continue;
    count(below, run);
    const base = /([A-Za-z])\s*$/.exec(before)?.[1];
    if (base) siblings.set(base, (siblings.get(base) || new Set()).add(run));
  }
  return { runs, below, called, siblings, scripted, alone, counts };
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
    for (const [, formula] of sentence.matchAll(/\u0001([^\u0002]*)\u0002/g)) for (const [, sign, run] of formula.replace(SET, ' ').replace(/\\[A-Za-z@]+/g, ' ').matchAll(/([_^]\s*\{\s*)?(?<![A-Za-z])([A-Za-z]{2,4})(?![A-Za-z])/g)) (sign ? below : line).add(run);
    for (const [w] of sentence.replace(/\u0001[^\u0002]*\u0002/g, ' . ').replace(/\\[A-Za-z@]+/g, ' ').matchAll(/\p{L}+|[^\p{L}\s~{}-]/gu)) words.push(/^\p{L}/u.test(w) ? w.toLowerCase() : null);
    all.push({ below, line, words });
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
  const { runs, below, called, siblings, scripted, alone, counts } = runsIn(typed.replace(SET, ' ').replace(/\\[A-Za-z@]+|\\./g, ' '));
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
  const isBesideItsLetters = (run) => formulas.some((part) => { const own = part.match(/[A-Za-z]+/g) || []; return own.includes(run) && [...run].some((c) => own.includes(c)); });
  const words = source.words();
  const texts = source.own().filter((file) => !/\.(?:sty|cls|bst|bbl|def|cfg|clo)$/i.test(source.files[file] || '')).map((file) => source.plainLines(file).join('\n').replace(/\\begin\s*\{thebibliography\}.*/s, ''));
  const initials = (list, run) => list.length === run.length && list.every((w, i) => w.length > 1 && w[0].toLowerCase() === run[i].toLowerCase());
  const isOf = (text, run) => initials((text.match(/\p{L}+/gu) || []).slice(-run.length), run);
  // "the Grain number (Gr)"
  const beginsLast = (list, run) => /^[A-Z][a-z]$/.test(run) && (list.match(/\p{L}+/gu) || []).slice(-3).some((w) => w.length > 4 && w.toLowerCase().startsWith(run.toLowerCase()));
  // formulas that are such a run and nothing else
  const solo = new Set([...parts.matchAll(/(?:\$|\\\()\s*(?:\\%\s*)?(?:\\(?:mathrm|text|mathit)\s*\{\s*)?([A-Za-z]{2,5})\s*\}?\s*(?:\$|\\\))/g)].map((m) => m[1]));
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
    const prose = text.replace(MATH, (m) => (m.length < 400 ? ` \u0001${m}\u0002 ` : ' ')).replace(CALLS, ' ');
    // "the dark energy density $\rho_{DE}$", "$\omega_{CS}$ is the cold stone form" and "the average $Z_{av}$"
    for (const [, list, formula, behind = ''] of prose.matchAll(/((?:\p{L}+[\s~,-]+){1,6})?\u0001([^\u0002]*)\u0002(?=(?:\s*((?:\p{L}+[\s~-]+){2,7}))?)/gu)) {
      if (formula.length > 60) continue;
      for (const [, sign, run] of formula.replace(/\\[A-Za-z@]+/g, ' ').matchAll(/([_^]\s*\{\s*)?(?<![A-Za-z])([A-Za-z]{2,4})(?![A-Za-z])/g)) {
        if (!isPair(run) || follows(run) || (apart(run) === run.length && !(sign && below.has(run)) && !calls.has(run) && !isRightBehind(run, sign, formula, list))) continue;
        const before = (list || '').match(/\p{L}+/gu) || [];
        const after = (/^(?:(?:denotes?|represents?|stands? for)\s+(?:(?:the|an?|its)\s+)?|(?:(?:is|are|be)\s+)?(?:the|an?|its)\s+)(.*)/s.exec(behind)?.[1].match(/\p{L}+/gu) || []).slice(0, run.length + 2);
        if (startsPair(before.slice(before.findLastIndex((w) => w.length < 3 || SMALL.test(w)) + 1), run) || startsPair(after, run)) { if (sign) addBelow(run, 'called'); else add(run, 'called'); }
        else if (sign && [before.at(-1), before.at(-2)].some((w) => w?.length > 4 && w.toLowerCase().startsWith(run.toLowerCase())) && !isCounted(run)) addBelow(run, 'called');
      }
    }
    const own = sentencesIn(prose);
    sentences.push(...own, { below: new Set(), line: new Set(), words: [null] });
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
    // "the Grain number \(Gr\)"
    for (const [, list, run] of text.matchAll(/((?:\p{L}+[\s~-]+){1,3})(?:\$|\\\()\s*([A-Z][a-z])\s*(?:\$|\\\))/gu)) if (isPair(run) && beginsLast(list, run)) add(run, 'called');
  }
  const near = new Map();
  sentences.forEach((s, at) => {
    if (!s.below.size && !s.line.size) return;
    const around = [at - 1, at, at + 1].flatMap((n) => [null, ...(sentences[n]?.words || [])]);
    for (const run of new Set([...s.below, ...s.line])) {
      if (!isPair(run) || run.length > 3 || names.has(run) || follows(run)) continue;
      const small = run.toLowerCase();
      const said = new Set();
      around.forEach((w, i) => {
        if (!w) return;
        const list = around.slice(i, i + run.length);
        if (list.length === run.length && list.every((y, k) => y && y.length > 2 && y[0] === small[k] && !SMALL.test(y))) said.add(list.join(' '));
        if (beginsParts(w, small, words) || (s.below.has(run) && w.length > 5 && /^[A-Za-z][a-z]+$/.test(run) && w.startsWith(small))) said.add(w);
      });
      if (!near.has(run)) near.set(run, new Map());
      for (const phrase of said) count(near.get(run), phrase);
    }
  });
  const totalOf = (phrase) => pairs.get(phrase) || words.get(phrase) || 0;
  const isValue = (run) => new RegExp(`(?<![A-Za-z_^{\\\\])${run}\\s*(?:=|\\\\approx|\\\\simeq|\\\\sim)\\s*\\d`).test(typed);
  if (isOnKeys) for (const run of runs.keys()) if (/^(?:pk|sk|ek|dk|vk|mpk|msk)$/.test(run)) add(run, 'key');
  for (const run of short) {
    if ((inText.get(run) || 0) > 1 && apart(run) < run.length) add(run, 'prose', run.length === 2 && apart(run) > 0 && below.has(run) && 'words');
    if (run.length > 1 && below.has(run) && (inText.get(run) || 0) > 2) addBelow(run, 'prose');
    if (/^[A-Z][a-z]$/.test(run) && upright.has(run) && (apart(run) < 2 || !isBesideItsLetters(run))) add(run, 'set');
    // Re(z), typed so beside an \Im
    if (/^(Re|Im)$/.test(run) && calls.has(run) && (['Re', 'Im'].some((w) => w !== run && (upright.has(w) || calls.has(w))))) add(run, 'set');
    if (/^(?:SU|SO|SL|GL|Sp|SE|PSL|PGL|PSU|USp|OSp)$/.test(run) && calls.has(run) && isOnGroups) add(run, 'group');
    // ABS(x), again and again, some of whose letters is nowhere else
    if (/^[A-Z]{3,5}$/.test(run) && runs.get(run) > 2 && !follows(run) && apart(run) < run.length - 1) add(run, 'key');
    if (isOnKeys && /^(?:ct|crs)$/.test(run) && apart(run) < 2) add(run, 'key');
    // $pk = (a, b)$: no product is a pair
    if (/^[a-z]{2,3}$/.test(run) && !follows(run) && new RegExp(`(?:^|\\n|[$,;&(])\\s*${run}\\s*(?::?=|\\\\gets|\\\\leftarrow)\\s*(?:\\\\left)?\\([^()=]*,[^()=]*\\)\\s*(?:$|[$.,;\\n\\\\])`).test(parts) && apart(run) < run.length) add(run, 'given');
    // \rho_{DE} and P_{DE} beside "dark energy", though D and E follow each other
    if (/^[A-Z]{2}$/.test(run) && run[0] !== run[1] && below.get(run) === runs.get(run) && apart(run) === 0 && [...pairs].some(([pair, n]) => n > 1 && initials(pair.split(' '), run)) && !short.some((o) => o !== run && below.has(o) && [...o].some((c) => run.includes(c)))) add(run, 'called');
    // $NB = 3$, and "where $SC$ denotes the number of scales"
    if (/^[A-Z]{2,4}$/.test(run) && new Set(run).size === run.length && !names.has(run) && (defined.has(run) || (apart(run) < run.length && new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*=\\s*\\d[\\d.,]*\\s*(?:\\$|\\\\\\))`).test(parts)))) add(run, 'given');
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
      else if (isShown && !below.has(run) && (apart(run) === 0 || (isValue(run) && apart(run) < run.length))) add(run, 'called');
    }
    // C_{mid}: a word that is an index
    if (run.length === 3 && below.has(run) && words.has(run) && !SMALL.test(run) && /[aeiou]/.test(run) && !isTurned && ![...run].every((c) => counts.has(c))) addBelow(run, 'label');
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
