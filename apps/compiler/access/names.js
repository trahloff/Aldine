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
const { withoutFormulas } = require('./formulas.js');
const { wordsWithGlosses } = require('./glosses.js');
const { utf8 } = require('./record.js');
const { gatherEvidence } = require('./nameevidence.js');
const { DOUBT, NAME, pointsOf } = require('./namepoints.js');
const { byPlaceOf, doubtsIn, isUnit, placesIn, weighName } = require('./namescore.js');
const { typedNames } = require('./typednames.js');

const DISPLAYS = 'equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat|tikzpicture';
const CALLS = /\\(?:[a-zA-Z]*(?:ref|cite)[a-zA-Z]*|label|input|include|includegraphics|usepackage|begin|end)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g;
const SET = /\\(?:text\w*|[mhf]box|math(?:rm|sf|it|tt|bf)|operatorname|label|(?:eq)?ref|cite\w*|begin|end|tag|[hv]space|color|textcolor|bm|boldsymbol)\*?\s*\{[^{}]*\}/g;
/** What is no name whatever shows it: dx, Roman numbers, short words, and the axes xy, xz and yz. */
const NEVER = /^(?:d[a-zA-Z]|[IVX]+|[x-z]{2,3}|[X-Z]{2,3}|hkl|th|st|nd|rd|if|in|is|to|of|on|or|as|at|by|be|we|it|an)$/;
/** Names known by a word of the text: homologies, and functions of algebra. */
const KNOWN = { Im: /^(?:images?|imagen|imagem|immagine|bild)$/, rg: /^(?:rang|rangs|rango|rangos|ranghi)$/, do: /^(?:interven(?:tion|tions|tional|e)|caus(?:al|ally|ality))$/, ad: /^adjoint$/, ind: /^(?:index|indices|induced|induction)$/, HH: /^hochschild$/, HP: /^periodic$/, HC: /^cyclic$/, HF: /^floer$/, IH: /^intersection$/, CH: /^chow$/, SH: /^symplectic$/, QH: /^quantum$/, PH: /^(?:primitive|persistent|persistence)$/, DR: /^rham$/, FT: /^fourier$/, rk: /^ranks?$/, ch: /^chern$/, gr: /^(?:graded|filtrations?)$/, Gr: /^(?:grassmann\w*|graded|filtrations?)$/ };
/** Groups of matrices. */
const GROUPS = /^(?:SU|SO|SL|GL|Sp|SE|PSL|PGL|PSU|USp|OSp)$/;
/** Letters of one family of indices: p_{kln}, T_{kq}. */
/** Two letters of an index that are more often places than the head of a word. */
const ALL_LETTERS = /^[A-Z][ijklmnt]$/;
/** Two letters that count side by side, \Theta_{nm} and x_{ij}. */
const PAIRS = /^(?:ij|ji|ik|ki|jk|kj|kl|lk|lm|mn|nm|ab|ba|bc|pq|qp|rs|sr|xy|yx)$/;
const PLACES = /^(?:[a-d]+|[i-nq]+|[p-s]+|[u-z]+)$/i;
/** First parts of words that are no words by themselves, photo-detector and non-local. */
const PREFIX = /^(?:anti|auto|bi|bio|co|counter|cross|de|dis|down|electro|ex|extra|geo|hydro|hyper|in|infra|inter|intra|iso|macro|magneto|mega|meta|micro|mis|mono|multi|nano|non|off|on|out|over|para|per|photo|poly|post|pre|pro|proto|pseudo|quasi|radio|re|semi|spectro|stereo|sub|super|supra|tele|thermo|trans|tri|ultra|un|under|uni|up)$/;
/** Small words of a sentence: of English, French, Spanish and German, those of Italian and Portuguese that are no others. The words of the text are compared without their accents. */
const SMALL = /^(?:che|nel|nella|del|della|dei|sono|gli|uma|dos|das|com|nao|por|pelo|pela|des|les|une|est|sont|que|qui|dans|sur|par|pour|avec|sans|aux|ses|son|cette|cet|ces|nous|ici|soit|mais|donc|alors|los|las|del|una|unos|unas|con|por|para|sin|como|esta|este|son|sea|sus|nos|donde|der|die|das|dem|den|ein|eine|einen|einem|einer|eines|und|oder|mit|von|vom|zum|zur|fur|ist|sind|sei|hier|wir|als|auf|aus|bei|nach|uber|unter|durch|wie|auch|dass|wenn|the|and|for|are|was|with|that|this|from|has|have|its|not|but|can|let|then|thus|where|when|which|all|any|each|our|one|two|than|into|over|under|also|both|such|these|those|there|here|will|may|see|fig|eq|via)$/i;
/** The, a or its, and what stands so in the other languages. */
const ARTICLE = "(?:the|an?|its|les?|la|l'|une?|son|sa|el|los|las|una?|su|il|lo|gli|os?|as|uma?|der|die|das|dem|den|des|eine?[nmrs]?|seine?[nmrs]?)";
const WRITES = `(?:${'writes?|denote\\s+by|set|put|call|note|notons|ecrit|ecrivons|designe\\s+par|designons\\s+par|escrib(?:e|imos)|denot(?:a|amos)(?:\\s+(?:por|con))?|llamamos|scriviamo|denotiamo\\s+con|indichiamo\\s+con|escreve(?:mos)?|schreib(?:t|en)(?:\\s+wir)?|bezeichnen?(?:\\s+wir)?(?:\\s+mit)?|setzen(?:\\s+wir)?'.replace(/(?<=^|\|)[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`)})`;
const FOR = '(?:for|pour|para|per|fur)';
const IS = '(?:is|are|be|denotes?|represents?|stands?\\s+for|est|soit|designe|represente|es|sea|e|sia|seja|denota|representa|rappresenta|ist|sei|bezeichnet|bezeichne)';
/** What a name of two capitals is of: a BK-metric, une métrique BK, eine BK-Metrik. */
const KIND = '(?:metri[ck]|metrique|metrica|space|raum|manifold|structure|struktur|surface|property|condition|tree|graph|curve)';
const OF_KIND = '(?<!\\p{L})(?:metriques?|metricas?|espaces?|espacios?|structures?|estructuras?|surfaces?|superficies?|graphes?|grafos?|courbes?|curvas?)';
/** The end of "i-th", "$i$-ième", "$i$-ésima" and "$i$-te". */
const TH = '(?:th|st|nd|i?e(?:me)?s?|esim[oa]s?|te[nrs]?)';
/** Letters without their accents, "énergie" and "Übung" for what begins with E and U. */
const withoutMarks = (text) => text.normalize('NFD').replace(/(?<=\p{Script=Latin})\p{M}+/gu, '').normalize('NFC');
const count = (map, name) => map.set(name, (map.get(name) || 0) + 1);

/** {{ab}} is {ab}. */
const inOneBrace = (text) => text.replace(/\{\s*\{([^{}]*)\}\s*\}/g, '{$1}');
/** Whether what comes next is a later part of an index, the DT of d_{q,DT}, or one in brackets, \rho^{(DE)}, or behind a number, the j of \beta_{0j}. */
const isInIndex = (before) => /[_^]\s*\{(?:[^{}]*,|\s*\(|\s*\d+|\s*[a-hsuvwA-Z]\s*-)\s*$/.test(before);
/** What an x stands for in the short form of a word: tx of a transaction, rx of a receiver. A transmission stands beside t times x as well. */
const WITH_X = { tx: /^trans(?:action|mitter)/, rx: /^receiver/ };
/** Text whose letters with a TeX accent are letters again: Fr\'echet is one word. */
const withoutAccents = (text) => text.replace(/\\(?:['`^"~=.]\s*|[cvuHk](?:\s+|(?=\{)))(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, (_, one, other) => one || other);

/** The letter at the end of a text, also in the braces of its face, \\mathcal{L}. */
const baseIn = (text) => { const [, held, one] = /(?:(?<![_^]\s*)\{\s*([A-Za-z])\s*\}|([A-Za-z]))\s*$/.exec(text) || []; return held || one; };

/** The letters of formulas as they stand there: how often each run, below or above something, with an argument; the letters by themselves, and those of them that are indices. */
function runsIn(bare) {
  const [runs, below, called, siblings, scripted] = [new Map(), new Map(), new Map(), new Map(), new Map()];
  const [alone, counts, single] = [new Set(), new Set(), new Map()];
  for (const m of bare.matchAll(/([_^]\s*(?:\{\s*)?)?(?<![A-Za-z])([A-Za-z]+)/g)) {
    const [whole, sign, run] = m;
    // of x_abc only the a stands below, and what begins there is no name: k_BT
    // but ^pRic is p above and Ric
    if (sign && !sign.includes('{') && run.length > 1) { alone.add(run[0]); counts.add(run[0]); if (run.length === 2) alone.add(run[1]); if (/^[A-Z][a-z]{2,}$/.test(run.slice(1))) { count(runs, run.slice(1)); if (/^\s*[_^]/.test(bare.slice(m.index + whole.length, m.index + whole.length + 4))) count(scripted, run.slice(1)); } continue; }
    // 3D and 2D say nothing of a D
    if (run === 'D' && /[1-4]\s*$/.test(bare.slice(Math.max(0, m.index - 2), m.index))) continue;
    const isPart = !sign && isInIndex(bare.slice(Math.max(0, m.index - 30), m.index));
    if (run.length === 1) {
      alone.add(run);
      if (sign || isPart) { counts.add(run); const of = baseIn(bare.slice(Math.max(0, m.index - 7), m.index)) || ''; single.set(of, (single.get(of) || new Set()).add(run)); }
      continue;
    }
    const behind = bare.slice(m.index + whole.length, m.index + whole.length + 9);
    if (/^\s*(?:[([]|:(?!=))/.test(behind)) count(called, run); // rk(M), and the map rk: X → C
    if (!sign && /^\s*[_^]/.test(behind)) count(scripted, run);
    count(runs, run);
    if (isPart && /^\s*(?:[,}]|\)\s*\})/.test(behind)) { count(below, run); continue; }
    const before = bare.slice(Math.max(0, m.index - 24), m.index);
    // \phi_0^{cr}, \mathcal{L}^{cr} and \vec{\psi}^{cr}, whose psi is no letter here, have an index as \phi^{cr} has one; 2^{cr} and (x)^{cr} have a power
    const isOfLetter = /[A-Za-z\s}]\s*_\s*(?:\w|\{[^{}]*\})\s*$|(?<![_^]\s*)\{\s*[A-Za-z]?\s*\}\s*$/.test(before);
    if (!sign || !/^\s*[,}]/.test(behind) || (sign[0] === '^' && !isOfLetter && /(?:^|[^A-Za-z\\])e\s*$|[\d})]\s*$/.test(before))) continue;
    count(below, run);
    const base = baseIn(bare.slice(Math.max(0, m.index - 7), m.index));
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
  const found = new Set([...parts.matchAll(/(?<![A-Za-z\\])([A-Za-z])\s*(?:\\to|\\rightarrow|\\longrightarrow)\s*(?:\+\s*)?\\infty/g)].map((m) => m[1]));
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

/** \\mathbf{Tb} and \\mathbf{BA}, categories: runs in bold whose letters do not stand in bold by themselves, as the matrix and the vector of \\mathbf{Ax} do. */
function boldNamesIn(source, text) {
  const faces = ['mathbf', 'boldsymbol', 'bm', ...[...source.definitions()].filter(([, { body, count: holes }]) => holes === 1 && /^\s*(?:\{\s*)?(?:\\ensuremath\s*\{\s*)?\\(?:mathbf|boldsymbol|bm)\s*(?:\{\s*)?#1[\s}]*$/.test(body || '')).map(([name]) => name)].filter((name) => /^[A-Za-z]+$/.test(name));
  const bodies = [...source.definitions()].filter(([, { body }]) => body && body.length < 60).map(([, { body }]) => body).join('\n');
  const [runs, alone] = [new Map(), new Set()];
  for (const [, held, one] of `${text}\n${bodies}`.matchAll(new RegExp(`\\\\(?:${faces.join('|')})(?![A-Za-z])\\s*(?:\\{\\s*([A-Za-z]+)\\s*(?:\\}|[_^(])|([A-Za-z]))`, 'g'))) { const run = held || one; if (run.length > 1) count(runs, run); else alone.add(run); }
  // three times or more a run is one also when one of its letters is there by itself: BA beside a set B; two letters found once, \\mathbf{AB} = 1, show nothing
  const isApart = (run) => { const n = new Set([...run].filter((c) => alone.has(c))).size; return (n === 0 && run.length > 2) || (n < new Set(run).size && runs.get(run) > 2); };
  // \newcommand{\BA}{\mathbf{BA}}: what the author has a command for is one thing
  for (const [, { body, count: holes }] of source.definitions()) { const run = !holes && new RegExp(`^[\\s{]*\\\\(?:${faces.join('|')})\\s*\\{\\s*([A-Za-z]{2,5})\\s*\\}[\\s}]*$`).exec(body || '')?.[1]; if (run) runs.set(run, 3 + (runs.get(run) || 0)); }
  // \mathbf{QRSR} of the matrices Q, R and S, which the text has no such word for
  source.boldProducts = new Set([...runs.keys()].filter((run) => /^[A-Z]{3,}$/.test(run) && !isApart(run) && !source.words().has(run.toLowerCase())));
  // \mathbf{FP}^{k+2} once, beside \mathbf{RP} and \mathbf{CP} of projective spaces
  if (['RP', 'CP'].some((run) => runs.has(run) && isApart(run))) for (const run of ['FP', 'HP', 'KP', 'OP']) if (runs.has(run)) runs.set(run, 3 + runs.get(run));
  return new Set([...runs.keys()].filter((run) => run.length < 6 && !NEVER.test(run) && isApart(run) && ![...runs.keys()].some((o) => o !== run && o.length === run.length && [...o].reverse().join('') === run)));
}

/** Whether the text has words one behind the other that begin with these letters. */
const isSpelledOut = (source, run) => source.own().some((file) => new RegExp(`(?<!\\p{L})${[...run].map((c) => `${c}\\p{L}{2,}`).join('[\\s~-]+')}`, 'iu').test(source.plainLines(file).join('\n')));

/** The capitals typed in one group of script, \\mathcal{BT}_n: a product has one for each letter, and \\mathcal{AB} may be A and B. The bundle \\mathcal{TM} of M is none. */
/** BC_n, the one root system with two letters, in a paper about roots. */
const isOfRoots = (words) => words.has('roots') || (words.has('root') && ['system', 'systems', 'weyl'].some((w) => words.has(w)));
function scriptNamesIn(source, text) {
  const words = source.words();
  const bodies = [...source.definitions()].filter(([, { body }]) => body && body.length < 60).map(([, { body }]) => body).join('\n');
  const [runs, parted, script] = [new Set(), new Set(), `${text}\n${bodies}`];
  for (const [, run, more] of script.matchAll(/\\(?:mathcal|mathscr)\s*\{\s*([A-Z]{2,4})\s*\}([a-z]?)/g)) (more ? parted : runs).add(run); // \mathcal{RH}om is R and Hom
  // {\mathcal P\mathcal S\mathcal G}(X), the plane strip group
  for (const [whole] of script.matchAll(/(?:\\(?:mathcal|mathscr)\s*(?:\{\s*[A-Z]\s*\}|(?<=\s)[A-Z](?![A-Za-z]))\s*){3,4}/g)) { const run = whole.replace(/\\[a-z]+/g, '').match(/[A-Z]/g).join(''); if (isSpelledOut(source, run)) runs.add(run); }
  return new Set([...runs].filter((run) => !parted.has(run) && ([...run].some((c, i) => i && c.charCodeAt() !== run.charCodeAt(i - 1) + 1) || (run === 'BC' && isOfRoots(words))) && !(/^T.$/.test(run) && [...words.keys()].some((w) => /^(?:co)?tang/.test(w))) && !runs.has([...run].reverse().join(''))));
}

const JOINS = /^(?:et|ou|or|and|und)$/;
/** Small words that stand between those a short name is made of: pressão no fundo do poço. */
const STOP = /^(?:of|in|on|to|by|a|an|at|as|is|or|de|du|la|le|et|en|un|au|a|do|da|dos|das|no|na|nos|nas|ao|em|um|e|o|os|as|el|al|y|se|di|il|lo|i|im|am|zu)$/;
/** Whether capitals are a small word of a line in capitals, the LA of LA BASE and the OF of ART OF WAR: no short name of the text, as TE in "TE-TM" is. */
function isOfHeading(text, run, at) {
  if (!SMALL.test(run) && !/^(?:in|is|to|of|on|or|as|at|by|be|we|if|it|an|do|no|so|my|us|he|le|la|de|du|en|et|un|au|ou|il|ne|se|ce|sa|si|tu|je|ma|el|al|es|lo|su|te|tu|mi|me|yo|os|ao|um|da|di|ed|ma|io|im|am|zu|um|ob|er|so|wo)$/i.test(run)) return false;
  const [before, after] = [text.slice(Math.max(0, at - 40), at).match(/(\p{L}+)[^\p{L}.;:!?,\/–-]*$/u)?.[1], text.slice(at + run.length, at + run.length + 40).match(/^[^\p{L}.;:!?,\/–-]*(\p{L}+)/u)?.[1]];
  return [before, after].some((w) => w && w.length > 1 && w === w.toUpperCase());
}

/** What has a capital in script and the rest in italics, \mathcal{H}om and {\cal B}or. */
const BEGUN_IN_SCRIPT = /^(?:Hom|Ext|End|Tor|Aut|Iso|Der|Bor|Top|Sets?|Cat|Mod|Vect?|Q?Coh|Sch|Rep|Alg|Grp|Ann|Pic|Map|Fun|Lie|Sym|Spec|Proj)$/;

/** Names whose capital alone is in script, \mathcal{H}om and \mathscr Set: an operator \mathcal{L} before u is none. */
function namesBegunInScript(source, text) {
  const own = [...source.definitions()].map(([name, { body, count: holes }]) => [name, !holes && /^\s*(?:\{\s*)?(?:\\ensuremath\s*\{\s*)?\\(?:mathcal|mathscr|cal|scr)(?![A-Za-z])\s*(?:\{\s*)?([A-Z])[\s}]*$/.exec(body || '')?.[1]]).filter(([name, letter]) => letter && /^[A-Za-z]+$/.test(name));
  const plain = own.reduce((t, [name, letter]) => t.replace(new RegExp(`\\\\${name}(?![A-Za-z])`, 'g'), `\\mathcal{${letter}}`), text);
  const [tails, others, inOne] = [new Map(), new Set(), new Set()];
  for (const [, a, b, c, tail] of plain.matchAll(/(?:\{\s*\\(?:cal|scr)\s+([A-Z])\s*\}|\\(?:mathcal|mathscr|cal|scr)(?:\s*\{\s*[RL]?([A-Z])\s*\}|\s+([A-Z])))\s*([a-z]{0,5}(?:(?<=[a-z])[A-Z][a-z]{2,4})?)(?![A-Za-z])/g)) { const letter = a || b || c; if (tail) count(tails, letter + tail); else others.add(letter); if (c && /^[a-ei-t]$/.test(tail)) inOne.add(letter + tail); }
  const words = source.words();
  // \mathscr Bk again and again without braces, and G never in script by itself; \mathcal{L}u is what an operator does to u
  const isAlways = (run) => inOne.has(run) && !others.has(run[0]) && tails.get(run) > 3 && [...tails.keys()].filter((o) => o[0] === run[0]).every((o) => tails.get(o) > 3);
  // \mathcal{F}en for the set of all fences
  const isSaid = (run) => (!others.has(run[0]) || (run.length > 2 && !/^d/.test(run.slice(1)) && [...words.keys()].some((w) => w.length > run.length + 1 && w.startsWith(run.toLowerCase())))) && /[aeiouy]/.test(run.slice(1)) && [...words.keys()].some((w) => w.startsWith(run.toLowerCase()) && w.length !== run.length + 1);
  const begun = [...tails.keys()].filter((run) => (run.length > 2 && (/[a-z][A-Z]/.test(run) || BEGUN_IN_SCRIPT.test(run) || (run.length > 3 && words.has(run.toLowerCase())) || isSaid(run))) || (run.length === 2 && isAlways(run)));
  // \mathscr Wl, once, beside \mathscr Bk
  return new Set(begun.some((run) => run.length === 2) ? [...begun, ...[...tails.keys()].filter((run) => run.length === 2 && inOne.has(run) && !others.has(run[0]))] : begun);
}

/** Two small letters that one \mathfrak holds, where none does either alone: no product of two ideals. */
function pairsInFraktur(text) {
  const all = [...text.matchAll(/\\(?:mathfrak|frak)(?![A-Za-z])\s*(?:\{\s*([a-z]{1,2})\s*\}|([a-z])(?![A-Za-z]))/g)].map((m) => m[1] || m[2]);
  const alone = new Set(all.filter((run) => run.length === 1));
  const times = new Map();
  for (const run of all) if (run.length === 2) count(times, run);
  return [...times.keys()].filter((run) => times.get(run) > 1 && run[0] !== run[1] && ![...run].some((c) => alone.has(c)));
}

/** What the first group of an expression holds, each once. */
const firstOf = (expression, text) => new Set([...text.matchAll(expression)].map((m) => m[1]));

/** The formulas of each sentence, with the words right before and behind them. */
function prosesIn(prose) {
  return prose.split(/(?<=[\p{L}\u0002)][.!?])\s+(?=[\p{Lu}\u0001\\])|\n\s*\n|\\(?:item|par|section|subsection)\b/u).filter((s) => s.includes('\u0001') && s.length < 6000).map((s) => {
    const pieces = s.split(/\u0001([^\u0002]*)\u0002/);
    const wordsIn = (text) => (text || '').replace(/\\[A-Za-z@]+/g, ' ').match(/\p{L}+/gu) || [];
    const own = pieces.map((piece, i) => (i % 2 ? [] : wordsIn(piece)));
    const formulas = pieces.filter((_, i) => i % 2);
    return { formulas, wordsBefore: formulas.map((_, i) => own[2 * i].slice(-6)), wordsBehind: formulas.map((_, i) => own[2 * i + 2].slice(0, 6)), sentence: own.flat() };
  });
}

/** { names: Map from each name to what shows it, below: Set of those that are one only as an index }. */
function namesIn(source) {
  const names = new Map();
  const onlyBelow = new Map();
  /** `place`: false for a name everywhere, 'index' for one only there, 'words' for one also where it has an index or an argument of its own. */
  // c_{krb} of the spot (k, r), or added up over k and r, has three indices, whatever stands beside it
  let isSpread = () => false;
  const add = (name, why, place = false) => { if (why === 'sister' && !names.has(name) && isSpread(name)) return; if (!place) onlyBelow.delete(name); else if (!names.has(name) || (place === 'words' && onlyBelow.has(name))) onlyBelow.set(name, place); if (!names.has(name)) names.set(name, why); };
  const found = { names, below: onlyBelow, bold: new Set(), taken: new Set() };
  const parts = [...source.partsInFormulas(false, true)].join('\n');
  found.bold = boldNamesIn(source, parts);
  found.script = scriptNamesIn(source, parts);
  // \DeclareMathOperator{\GK}{\mathbb{GK}}: one name, where \mathbb{RP} may be two
  // $\sf Hut$ without braces, \mathfrak{turn}, and {\bf bh}(w)
  found.faced = new Set([...[...parts.matchAll(/\\(?:sf|mathsf)(?:\s+|\s*\{\s*)([A-Za-z]{2,8})(?![A-Za-z])/g)].filter(([, run]) => run.length > 2 && !NEVER.test(run)).map(([, run]) => `sf ${run}`), ...[...parts.matchAll(/\\(?:mathfrak|frak)(?:\s+|\s*\{\s*)([a-z]{3,10})(?![A-Za-z])/g)].filter(([, run]) => /[aeiouy]/.test(run)).map(([, run]) => `frak ${run}`),
    // \mathfrak{ce} again and again, and neither c nor e in fraktur by itself
    ...pairsInFraktur(parts).map((run) => `frak ${run}`), ...[...parts.matchAll(/\{\s*\\bf\s+([a-z]{2,6})\s*\}\s*\(/g)].map(([, run]) => `bf ${run}`),
    // \mathbf{ev} of an evaluation, though \mathbf{e} and \mathbf{v} are there too
    ...[...parts.matchAll(/\\mathbf\s*\{\s*([a-z]{2,4})\s*\}/g)].filter(([, run]) => !NEVER.test(run) && !SMALL.test(run) && [...source.words()].some(([w, n]) => w.length > run.length + 4 && w.startsWith(run) && n > 0)).map(([, run]) => `bf ${run}`)]);
  found.board = new Set(source.own().flatMap((file) => [...source.plainLines(file).join('\n').matchAll(/\\DeclareMathOperator\*?\s*(?:\{\s*)?\\[A-Za-z]+\s*(?:\}\s*)?\{\s*\\(?:mathbb|mathds|Bbb)\s*\{\s*([A-Z]{2,4})\s*\}\s*\}/g)].map((m) => m[1])));
  // \mathbb{AW} again and again, capitals that one \mathbb holds, where no other holds them turned round; \mathbb{CP}^2 stays as it is, for its 2 is no square
  found.onBoard = new Set();
  const onBoard = new Map();
  for (const [, run] of parts.matchAll(/\\(?:mathbb|mathds|Bbb)\s*\{\s*([A-Z]{2,4})\s*\}/g)) if (new Set(run).size > 1 && !/^(?:[NZQRCF]{2}|[CRH]P)$/.test(run)) count(onBoard, run);
  for (const [run, n] of onBoard) if (n > 1 && !found.board.has(run) && !onBoard.has([...run].reverse().join(''))) found.onBoard.add(run);
  found.begun = namesBegunInScript(source, parts);
  const all = [...source.partsInFormulas()].join('\n');
  for (const [, w] of all.matchAll(/(?:^|\n|[$,;&]|\\\()\s*([A-Za-z]{3,})\s*(?:\\gets(?![A-Za-z])|\\leftarrow(?![A-Za-z])|:=|\\coloneqq(?![A-Za-z]))/g)) if (/^[A-Za-z][a-z]{2,}$/.test(w) && /[aeiouy]/i.test(w)) add(w, 'given');
  const kinds = new Set(all.match(/(?<![A-Za-z\\{])[TF][PN]R?(?![A-Za-z])|(?<=\{\s*)[TF][PN]R?(?=\s*\}|\s*[-+])/g) || []);
  if (kinds.size > 1 && [...kinds].some((k) => k[1] === 'P')) for (const k of kinds) add(k, 'kinds');
  // P(A | do(T = t)), an intervention
  if (/(?<![A-Za-z\\])do\s*\([^()]{1,40}=/.test(parts)) add('do', 'called', 'words');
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
  const { runs, below, called, siblings, scripted, alone, counts, single } = runsIn(inOneBrace(typed).replace(SET, ' ').replace(/([_^])\s*\\(?:infty|ast|star|perp|prime|dagger|circ|bullet|top|times|vee|pm|mp)(?![A-Za-z])/g, '$1{} ').replace(/\\[A-Za-z@]+|\\./g, ' '));
  const short = [...runs.keys()].filter((run) => run.length > 1 && run.length < 6 && !NEVER.test(run));
  // each run is held against the others: a paper has some 150, and no writer waits a minute for a text made to be slow
  if (runs.size > 1500) return found;
  const ofTwo = placesOfTwo(typed);
  found.places = new Set(ofTwo);
  if (!short.length && !/(?<![A-Za-z])(?:III?|df|BC|[XYZ]{2,3}|(?:[A-Z][a-z]+){2,})(?![A-Za-z])/.test([...runs.keys()].join(' ')) && ![...below.keys()].some((run) => run.length > 5 || /^(?:d[a-z]|st|nd|th|rd)$/.test(run))) return found;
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
  const words = wordsWithGlosses(source.words());
  const texts = source.own().filter((file) => !/\.(?:sty|cls|bst|bbl|def|cfg|clo)$/i.test(source.files[file] || '')).map((file) => utf8(source.plainLines(file).join('\n')).replace(/\\begin\s*\{thebibliography\}.*/s, '')).map(withoutAccents).map(withoutMarks);
  const initials = (list, run) => list.length === run.length && list.every((w, i) => w.length > 1 && w[0].toLowerCase() === run[i].toLowerCase());
  const isOf = (text, run) => initials((text.match(/\p{L}+/gu) || []).slice(-run.length), run);
  // "the Grain number (Gr)"
  const beginsLast = (list, run) => /^[A-Z][a-z]$/.test(run) && (list.match(/\p{L}+/gu) || []).slice(-3).some((w) => w.length > 4 && w.toLowerCase().startsWith(run.toLowerCase()));
  // formulas that are such a run and nothing else
  const solo = new Set([...parts.matchAll(/(?:\$|\\\()\s*(?:\\%\s*)?(?:\\(?:mathrm|text|mathit)\s*\{\s*)?([A-Za-z]{2,5})\s*(?:\}\s*)?(?:\$|\\\))/g)].map((m) => m[1]));
  /** Whether all of a value are names in an upright face, or commands that write one, whatever they have below and above. */
  const isOfNames = (value) => {
    const isUpright = (body) => /^\s*(?:\\ensuremath\s*)?\{*\s*\\(?:mathrm|text|textrm|operatorname|rm|mathsf|textsc)\*?(?![A-Za-z])\s*(?:\{\s*)?[A-Za-z]{2,}/.test(body);
    const definitions = new Map(source.definitions());
    const bare = value.replace(/[_^]\s*(?:\{(?:[^{}]|\{[^{}]*\})*\}|\\?[A-Za-z0-9]+)/g, ' ');
    const named = bare.replace(/\\(?:mathrm|text|textrm|operatorname|mathsf)\*?\s*\{\s*[A-Za-z]{2,}\s*\}/g, '@').replace(/\\([A-Za-z]+)/g, (all, name) => (isUpright(definitions.get(name)?.body || '') || texts.some((text) => new RegExp(`\\\\DeclareMathOperator\\*?\\s*(?:\\{\\s*)?\\\\${name}(?![A-Za-z])`).test(text)) ? '@' : all));
    return /@/.test(named) && /^[\s@+\-(){},.\/]*$/.test(named);
  };
  /** Whether the run is the "and" or "or" of the text: "index et exponent 1" is no H^1_{et}. */
  const isJoining = (run) => JOINS.test(run) && texts.some((text) => new RegExp(`[\\p{L},;]\\s+${run}\\s+\\p{L}`, 'u').test(text));
  const isAlwaysSolo = (run) => runs.get(run) === [...parts.matchAll(new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))`, 'g'))].length;
  /** A text with its formulas between two marks. */
  const withMarks = (text) => withoutFormulas(text.replace(/\\(?:emph|textit|textbf|textsl)\s*\{/g, ''), (m) => (m.length < 400 ? ` \u0001${m}\u0002 ` : ' '), { names: DISPLAYS }).replace(CALLS, ' ');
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
    for (const [whole, list, run] of text.matchAll(/(?<!\p{L})((?:\p{L}+[\s~-]+){1,6})\(\s*(?:\\\w+\s*\{\s*)?(?:(?:\$|\\\()\s*)?(?:\\\w+\s*\{\s*)?([A-Za-z]{2,5})\s*(?:\}+\s*)?(?:(?:\$|\\\))\s*)?\}?s?\s*[),;:=]/gu)) if (isPair(run) && (isOf(list, run) || beginsLast(list, run))) addCalled(run, /\$|\\\(/.test(whole.slice(list.length)));
    for (const [whole, run, list] of text.matchAll(/(?<![A-Za-z\\])([A-Za-z]{2,5})\}?\$?\s*\(\s*(?:the\s+)?((?:\p{L}+[\s~-]+){1,5}\p{L}+)/gu)) if (isPair(run) && isOf(list.split(/[\s~-]+/).slice(0, run.length).join(' '), run)) addCalled(run, whole.includes('$'));
    const prose = withMarks(text);
    // "the dark energy density $\rho_{DE}$", "$\omega_{CS}$ is the cold stone form" and "the average $Z_{av}$"
    for (const [, list, formula, behind = ''] of prose.matchAll(/((?<!\p{L})(?:\p{L}+[\s~,-]+){1,6})?\u0001([^\u0002]*)\u0002(?=(?:\s*((?:\p{L}+[\s~-]+){1,7}\p{L}+))?)/gu)) {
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
    const said = prose.replace(/\u0001[^\u0002]*\u0002|\\[A-Za-z@]+/g, ' ');
    for (const { 0: run, index } of said.matchAll(/(?<![A-Za-z_^{\\])[A-Z][A-Za-z]{0,3}[A-Z](?=s?(?![A-Za-z}]))/g)) if (!isOfHeading(said, run, index)) count(inText, run);
  }
  // ---- a run whose letters all stand elsewhere by themselves is a product, unless its place in a formula or the words beside it say that it is one thing
  const escaped = (run) => `(?<![A-Za-z\\\\])${run}(?![A-Za-z])`;
  const isTurnedOver = (run) => run.length === 2 && runs.has(run[1] + run[0]);
  /** Whether a formula begins with the run and gives it a value or a place: CV = σ/μ, which nobody writes of a product but as an equation of its own. */
  const isGivenValue = (run) => new RegExp(`(?:\\$|\\\\\\(|\\\\\\[|\\\\begin\\{(?:equation|align|gather)\\*?\\})\\s*(?:\\\\label\\{[^{}]*\\}\\s*)?${run}[\\s~&]*(?:=|:=|\\\\equiv|\\\\approx|\\\\sim|\\\\le|\\\\ge|<|>|\\\\in)(?![A-Za-z])`).test(parts);
  const initialsOf = (list, run, isEnd) => { const own = (list.match(/\p{L}+/gu) || []).filter((w) => !SMALL.test(w) && !/^(?:of|in|on|to|by|a|an|i|th|de|du|la|le|et|en|un|au|se|el|al|y|zu|im|am|es)$/i.test(w)); const part = isEnd ? own.slice(-run.length) : own.slice(0, run.length); return part.length === run.length && part.every((w, k) => w.length > 2 && w[0].toLowerCase() === run[k].toLowerCase()); };
  /** Operators typed by their letters, by a word of the text or their command: tr and ind. */
  const OPERATORS = { rg: /^(?:rang|rangs|rango|rangos|ranghi)$/, tr: /^traces?$/, ad: /^(?:adjoint|inner|automorphisms?)$/, ind: /^(?:index|indices|induced)$/, sgn: /^signs?$/, vol: /^volumes?$/, supp: /^supports?$/, diag: /^diagonal$/, cl: /^closures?$/, conv: /^convex$/, rk: /^ranks?$/, span: /^spans?$/, id: /^identity$/, Ric: /^ricci$/, Cat: /^(?:categor(?:y|ies|ical)|cat)$/, dim: /^dimensions?$/, det: /^determinants?$/, deg: /^degrees?$/, div: /^divergence$/, cov: /^covariances?$/, var: /^variances?$/, Lip: /^lipschitz$/, ker: /^kernels?$/, dom: /^domains?$/, ord: /^orders?$/, res: /^residues?$/, rot: /^rotation(?:al)?$/, vol: /^volumes?$/ };
  /** What nobody writes of four letters or more before a bracket but for the function. */
  const SURELY_CALLED = /^(?:diam|dist|rank|supp|diag|sign|span|conv|Hess|grad|curl|card|trace|corr|Area|Vol|argmax|argmin)$/;
  for (const run of short) {
    if (names.has(run) && !onlyBelow.has(run)) continue;
    const at = escaped(run);
    const has = (after) => new RegExp(at + after).test(typed);
    // what follows starts at every word of the text: only where the name is there at all, in a bracket or not
    const isInBrackets = new RegExp(`[(,]\\s*(?:\\\\\\w+\\s*\\{\\s*|\\$\\s*|\\\\\\(\\s*)?${run}`);
    for (const text of texts) {
      if (!text.includes(run)) continue;
      const hasBrackets = isInBrackets.test(text);
      // "the coefficient of variation (CV)" and "Brick Layers (BLs)", with a formula that gives it a value
      if (hasBrackets && /^[A-Z]{2,5}$/.test(run) && !isTurnedOver(run)) for (const [, list] of text.matchAll(new RegExp(`(?<!\\p{L})((?:\\p{L}+[\\s~-]+){1,6}\\p{L}+)\\s*[(,]\\s*(?:\\\\\\w+\\s*\\{\\s*)?${run}s?\\s*(?:\\}\\s*)?[),;]`, 'gu'))) if (initialsOf(list, run, true)) add(run, 'called', !isGivenValue(run) && !solo.has(run) && 'words');
      // "the coefficient of variation ($CV~=~\\sigma/\\mu$)"
      if (hasBrackets && /^[A-Z]{2,5}$/.test(run) && !isTurnedOver(run) && isGivenValue(run)) for (const [, list] of text.matchAll(new RegExp(`(?<!\\p{L})((?:\\p{L}+[\\s~-]+){1,6}\\p{L}+)\\s*[(,]\\s*(?:\\$|\\\\\\()\\s*${run}[\\s~]*(?:=|:=|\\\\equiv(?![A-Za-z]))`, 'gu'))) if (initialsOf(list, run, true)) add(run, 'called');
      // "We write $LT(z; y)$ for the loaf tray": nobody writes a product for a thing
      if (called.has(run) || scripted.has(run)) if (new RegExp(`\\b${WRITES}\\s+(?:\\$|\\\\\\()\\s*(?:[A-Za-z]\\s*=\\s*)?${run}\\s*(?:_|\\^|\\()[^$]{1,90}(?:\\$|\\\\\\))\\s+${FOR}\\s+${ARTICLE}\\s`).test(text)) add(run, 'called', 'words');
      // "where $KR_i$ is the $i$-th kneading round"
      if (scripted.has(run) || called.has(run)) for (const [, list] of text.matchAll(new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*(?:_|\\^|\\()[^$]{1,40}(?:\\$|\\\\\\))\\s+(?:${IS}\\s+)?${ARTICLE}\\s+(?:(?:\\$|\\\\\\()?\\s*\\w\\s*(?:\\$|\\\\\\))?\\s*(?:-\\s*)?${TH}\\s+)?((?:\\p{L}+[\\s~-]+){1,4}\\p{L}+)`, 'gu'))) if (initialsOf(list, run, false) && !MAKES.test(`${list} `)) add(run, 'called', 'words');
    }
    // tr(x^* x) of a trace, and ad(v): one thing in the brackets
    if (!names.has(run) && SURELY_CALLED.test(run) && has('\\s*(?:_\\s*(?:\\w|\\{[^{}]*\\})\\s*)?\\(')) add(run, 'called');
    // the curvature $Ric^k_W$
    if (run === 'Ric' && OPERATORS.Ric && words.has('ricci') && (scripted.has(run) || called.has(run))) add(run, 'called');
    if (OPERATORS[run] && (new RegExp(`\\\\DeclareMathOperator\\*?\\s*(?:\\{\\s*)?\\\\${run}(?![A-Za-z])`).test(texts.join('\n')) || ((has('\\s*\\(') || solo.has(run)) && [...words.keys()].some((w) => OPERATORS[run].test(w))))) add(run, 'called', apart(run) === run.length && 'words');
    if (run === 'ad' && has('\\s*\\(\\s*[A-Za-z]\\s*(?:\\)|\\()')) add(run, 'called', 'words');
    // ind : G → Z is a map with a name; gf : X → Z is one thing after another
    if (run.length > 2 && has('\\s*(?:_\\s*(?:\\w|\\{[^{}]*\\})\\s*)?:(?!=)[^$]{1,60}?\\\\(?:to|rightarrow|longrightarrow)(?![A-Za-z])')) add(run, 'given', 'words');
  }
  // an index of two letters or more is one label, unless the paper has it as places: another index of the same letter shares one with it, or both are listed, "for n, m ≤ N"
  const isListed = (run) => [...run].some((c, i) => i && new RegExp(`(?<![A-Za-z\\\\])(?:${run[i - 1]}\\s*(?:,|<|\\\\neq?(?![A-Za-z])|\\\\leq?(?![A-Za-z])|=)\\s*${c}|${c}\\s*(?:,|<|\\\\neq?(?![A-Za-z])|\\\\leq?(?![A-Za-z])|=)\\s*${run[i - 1]})(?![A-Za-z])`).test(typed));
  const summedOver = [...parts.matchAll(/\\(?:sum|prod|max|min|bigcup|bigoplus)(?![A-Za-z])\s*(?:\\limits\s*)?_\s*(?:\{([^{}]{1,40})\}|([A-Za-z]))/g)].map((m) => new Set((m[1] || m[2]).replace(/\\[A-Za-z]+/g, ' ').match(/[A-Za-z]/g) || []));
  isSpread = (run) => /^[a-z]{3}$/.test(run) && ![...words.keys()].some((w) => w.length > run.length + 1 && w.startsWith(run)) && (isListed(run) || summedOver.some((own) => [...new Set(run)].filter((c) => own.has(c)).length > 1));
  // l_{ti}, summed over t = 1, … and i ∈ T
  const isBound = (run) => [...run].every((c) => new RegExp(`[_({,]\\s*${c}\\s*(?:=|\\\\in(?![A-Za-z]))`).test(typed));
  // "each region $j$", "at time $t$"
  const isTold = (run) => texts.some((text) => new RegExp(`\\b(?:each|every|any|all|per|at|for|in|of)\\s+(?:the\\s+)?\\p{Ll}{3,}\\s+(?:\\$|\\\\\\()\\s*[${run}]\\s*(?:\\$|\\\\\\)|\\\\in(?![A-Za-z])|=)`, 'u').test(text));
  // I^{UA} beside Λ^\text{UA}, F_{bkg} beside σ_{\rm bkg}, D_{ds} beside D_\mathrm{ds}
  // L_{bw} beside L_\mathrm{bw}, though b and w are indices too; and K^{GB}, where every pair of capitals above or below is set upright somewhere
  const BASE = String.raw`(\\[A-Za-z]+|[A-Za-z])\s*[_^]\s*`;
  const setAt = new Set([...parts.matchAll(new RegExp(String.raw`${BASE}(?:\{\s*)?(?:\\(?:text|mathrm|textrm|rm)\s*\{|\\rm\s)\s*([A-Za-z]{2,4})\s*\}`, 'g'))].map(([, base, run]) => `${base} ${run}`));
  const isTypedAt = [...typed.matchAll(new RegExp(String.raw`${BASE}\{\s*([A-Za-z]{2,4})\s*\}`, 'g'))].map(([, base, run]) => [base, run]);
  const [pairsAt, pairsSet] = [new Set([...typed.matchAll(/[_^]\s*\{\s*([A-Z]{2})\s*\}/g)].map((m) => m[1])), new Set([...parts.matchAll(/[_^]\s*(?:\{\s*)?(?:\\(?:text|mathrm|textrm|rm)\s*\{|\\rm\s)\s*([A-Z]{2})\s*\}/g)].map((m) => m[1]))];
  // w_{ij} beside one w_\text{ij}: two places all the same, where the letters follow each other or both count elsewhere
  // but not \lambda_{kl} where the text speaks of a KL divergence
  const isShort = (run) => texts.some((text) => new RegExp(`(?<=[\\s(~])${run.toUpperCase()}[\\s~-]+\\p{Ll}{4,}`, 'u').test(text.replace(/\$[^$]*\$/g, ' $ ')));
  const isAbelian = (run) => run === 'ab' && [...words.keys()].some((w) => /^ab[eé]lian/.test(w));
  const arePlaces = (run) => /^(?:[i-n]{4,5}|[a-d]{4})$/.test(run) || (!isShort(run) && !isAbelian(run) && /^[a-z]{2,3}$/.test(run) && PLACES.test(run) && new Set(run).size === run.length && ([...run].every((c, i) => !i || c.charCodeAt() - run.charCodeAt(i - 1) === 1) || (run.length === 2 && ([...run].every((c) => counts.has(c)) || isListed(run)))));
  found.places = new Set(isTypedAt.filter(([base, run]) => setAt.has(`${base} ${run}`) && arePlaces(run)).map(([, run]) => run).concat([...ofTwo]));
  for (const [base, run] of isTypedAt) if (!arePlaces(run) && setAt.has(`${base} ${run}`) && !pairsAt.has(run[1] + run[0]) && runs.has(run) && !names.has(run) && (isPair(run) || /^d[a-z]$/.test(run))) add(run, 'set', 'index');
  const isTurned = (run) => run.length === 2 && run[0] !== run[1] && pairsAt.has(run[1] + run[0]);
  const family = [...pairsAt].filter((run) => !isTurned(run));
  if (family.length > 2 && family.every((run) => pairsSet.has(run))) for (const run of family) if (isPair(run)) add(run, 'set', 'index');
  for (const [, run] of parts.matchAll(/[_^]\s*(?:\{\s*)?(?:\\(?:text|mathrm|textrm|rm)\s*\{|\\rm\s)\s*([A-Za-z]{2,5})\s*\}/g)) if (runs.has(run) && !names.has(run) && !isTurned(run) && (isPair(run) || /^d[a-z]$/.test(run)) && ![...run].every((c) => counts.has(c)) && new RegExp(`[_^]\\s*\\{\\s*${run}\\s*\\}`).test(typed) && !(/[a-z]/.test(run) && PLACES.test(run))) add(run, 'set', 'index');
  // [mas], the unit of a row in a table
  for (const [, run] of parts.matchAll(/(?:\$|\\\()\s*\[\s*(mas|kpc|Mpc|arcsec|arcmin|GeV|MeV|keV)\s*\]\s*(?:\$|\\\))/g)) if (runs.has(run)) add(run, 'given');
  // r_{ph} of the photons and v_{sh} of a shock, two letters of one sound; S^{Ab} of what is abstract: only as an index, and begun so by a word of the text again and again
  for (const run of below.keys()) {
    if (names.has(run) || below.get(run) !== runs.get(run) || !/^(?:[pcs]h|[A-Z][a-z])$/.test(run) || ALL_LETTERS.test(run) || [...run].every((c) => new RegExp(`(?:\\$|\\\\\\()\\s*${c}\\s*(?:\\$|\\\\\\))`).test(parts))) continue;
    const low = run.toLowerCase();
    const isBegun = [...words].filter(([w]) => w.length > 4 && w.startsWith(low)).reduce((n, [, m]) => n + m, 0) > 3;
    if (isBegun && !runs.has([...run].reverse().join('')) && !new RegExp(`(?<![A-Za-z\\\\])e\\s*\\^\\s*\\{\\s*${run}`).test(typed)) add(run, 'label', 'index');
  }
  // S^{bdry} of a boundary: consonants alone, with the ends of the word
  for (const run of below.keys()) if (!names.has(run) && below.get(run) === runs.get(run) && /^[b-df-hj-np-tv-z]{4,5}y?$/.test(run) && !PLACES.test(run) && [...words].some(([w, n]) => n > 2 && w.length > run.length + 1 && w[0] === run[0] && w.at(-1) === run.at(-1) && new RegExp(`^${[...run].join('.*')}$`).test(w))) add(run, 'label', 'index');
  const labels = new Set(); // added last: what the words of the paper say goes first
  const isNamed = (run) => names.has(run) || labels.has(run);
  for (const run of short) {
    if (names.has(run) || below.get(run) !== runs.get(run) || !/^(?:[a-z]+|[A-Z]+)$/.test(run) || (new Set(run).size < run.length && !/^(?!(.)\1+$)[A-Z]{3,}$/.test(run)) || (/[a-z]/.test(run) && (PLACES.test(run) || follows(run))) || /^(?:[A-D]{2}|[I-NQ]{2}|[P-S]{2}|[U-Z]{2,3})$/.test(run) || isTurnedOver(run) || isListed(run) || isBound(run) || (run.length < 3 ? isCounted(run) || isTold(run) || apart(run) > 1 : run.length < 4 && [...run].every((c) => counts.has(c))) || new RegExp(`\\^\\s*\\{\\s*${run}\\s*\\}`).test(typed)) continue;
    const own = [...siblings].filter(([, all]) => all.has(run));
    // Ω_{aec} beside Ω_{abc}
    if (!own.length && (run.length < 3 || [...below.keys()].some((o) => o !== run && o.length === run.length && !isNamed(o) && (((PLACES.test(o) || follows(o)) && [...o].some((c) => run.includes(c))) || [...o].filter((c) => run.includes(c)).length > 1)))) continue;
    if (own.some(([base, all]) => [...run].some((c) => single.get(base)?.has(c)) || [...all].some((o) => o !== run && !isNamed(o) && ((o.length < 4 && [...o].some((c) => run.includes(c))) || (o.length === run.length && /[a-z]/.test(run) && (PLACES.test(o) || follows(o))))))) continue;
    labels.add(run);
  }
  // E_{kin} and T_{kin}, whose letters are none of the places i, k and n of a tensor
  if (/(?<![A-Za-z\\])[EKTUWP]\s*_\s*\{\s*kin\s*\}/.test(typed) && !runs.has('ki') && !runs.has('ik')) add('kin', 'label', 'index');
  // WF_{1,in} beside WF_{2,out}
  if (/[_^]\s*\{[^{}]*,\s*in\s*\}/.test(typed) && /[_^]\s*\{[^{}]*(?<![A-Za-z])out\s*\}/.test(typed)) add('in', 'label', 'index');
  // $acc$ and $loss$ on the line: a word of three letters or more none of which is anything by itself
  for (const run of short) if (run.length > 2 && !names.has(run) && /^[a-z]+$/.test(run) && /[aeiouy]/.test(run) && apart(run) === 0 && !below.has(run) && !follows(run) && !PLACES.test(run) && ![...runs.keys()].some((o) => o !== run && o.length < run.length && run.includes(o) && !names.has(o))) add(run, 'key');
  // ‖A‖_{HS}: no norm has places
  for (const [, run] of typed.matchAll(/(?:\\\||\\(?:right|[bB]igg?r?)?\s*(?:\\\||\\[rR]?[vV]ert|\\Vert)|\\r?Vert)\s*_\s*\{\s*([A-Z]{2,3}|op)\s*\}/g)) if (runs.has(run) && !/^[X-Z]+$/.test(run)) add(run, 'label', 'index');
  if (below.has('dR') && words.has('rham')) add('dR', 'label', 'index');
  // P^{ac}, of absolutely continuous measures, where no a, b and c are places
  if (below.has('ac') && below.get('ac') === runs.get('ac') && !['ab', 'bc', 'ca', 'abc'].some((o) => runs.has(o)) && ['absolutely continuous', 'absolument continue', 'absolument continues', 'absolutamente continua', 'absolutamente continuas', 'assolutamente continua', 'assolutamente continue', 'absolut stetig', 'absolut stetige', 'absolut stetigen'].some((pair) => pairs.get(pair) > 1)) add('ac', 'called', 'index');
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
    const words = withoutFormulas(text, () => ' ', { names: DISPLAYS });
    for (const [, run] of words.matchAll(/(?<![A-Za-z$\\_^{])([A-Z]{2,4})\s*=\s*\d/g)) if (solo.has(run)) defined.add(run);
    // "the correlation coefficient \text{\( CC \)}": all that the paper has of it stands by itself, behind its words
    for (const [, list, run] of text.matchAll(/(?<!\p{L})((?:\p{L}+[\s~-]+){1,4})\(?(?:\\text\s*\{\s*)?(?:\$|\\\()\s*([A-Z]{2,4})\s*(?:\$|\\\))/gu)) if (isPair(run) && isAlwaysSolo(run) && (isOf(list, run) || isOf(list.replace(/\p{L}+[\s~-]+$/u, ''), run)) && !MAKES.test(list)) add(run, 'called');
    // "the Grain number \(Gr\)"
    for (const [, list, run] of text.matchAll(/(?<!\p{L})((?:\p{L}+[\s~-]+){1,3})(?:\$|\\\()\s*([A-Z][a-z])\s*(?:\$|\\\))/gu)) if (isPair(run) && beginsLast(list, run)) add(run, 'called');
  }
  // "the $kb$-band", and ks that is taken from it: $kb-ks$
  const isLikeIt = (run, o) => o.length === run.length && [...o].filter((c, i) => c !== run[i]).length === 1;
  const bands = new Set();
  for (const text of texts) for (const [, run] of text.matchAll(/(?:\$|\\\()\s*([A-Za-z]{2,3})\s*(?:\$|\\\))[\s~]*-{1,2}[\s~]*(?:bands?|filters?|channels?|magnitudes?|mag|[Kk]anal\w*|[Bb]ander?|[Bb]and|[Mm]agnituden)(?!\p{L})/gu)) if (isPair(run) && !follows(run)) bands.add(run);
  for (const text of texts) for (const [, run] of text.matchAll(/(?<!\p{L})(?:bandes?|filtres?|canal|canaux|bandas?|filtros?|canales|canais)[\s~]+(?:\$|\\\()\s*([A-Za-z]{2,3})\s*(?:\$|\\\))/gu)) if (isPair(run) && !follows(run)) bands.add(run);
  // a table of definitions, "$au$ & Upper board of …" and "$ao$ & …", where u and o are nothing by themselves
  const rows = new Set();
  for (const text of texts) for (const [, run] of text.matchAll(/(?:(?:\\\\(?:\[[^\]]{0,60}\])?|\\[a-z]+(?:\{[^{}]*\})?)\s*|\n[^\S\n]*)(?:\$|\\\()\s*([a-z]{2,3})\s*(?:\$|\\\))\s*&\s*\p{Lu}\p{L}+(?:[\s-]+\p{L}+){2,}/gu)) if (isPair(run) && !follows(run)) rows.add(run);
  for (const run of rows) if ([...rows].some((o) => isLikeIt(run, o) && [...run].every((c, i) => c === o[i] || (!alone.has(c) && !alone.has(o[i]))))) bands.add(run);
  for (const run of [...bands]) for (const o of runs.keys()) if (isPair(o) && isLikeIt(run, o) && [...parts.matchAll(new RegExp(`(?<![A-Za-z\\\\])(?:${run}\\s*[-/]\\s*${o}|${o}\\s*[-/]\\s*${run})(?![A-Za-z])`, 'g'))].length) bands.add(o);
  for (const run of bands) add(run, 'given');
  // UL_{\rm old} = \ERR - \ERR: a value of names alone
  for (const [, run, value] of parts.matchAll(/(?:\}|\$|\\\[|\\\(|&|\\\\)\s*([A-Z]{2,4})\s*_\s*(?:\{\s*)?\\(?:rm|mathrm|text|textrm)(?![A-Za-z])(?:\s*\{)?[\sA-Za-z-]{2,}(?:\}+\s*)?(?:&\s*)?:?=\s*&?([^=&]{3,}?)(?:,?\s*(?:\\label\s*\{[^{}]*\}\s*)?(?:\\end\s*\{|\$|\\\]|\\\)|\\\\))/g)) if (isPair(run) && isOfNames(value)) add(run, 'given');
  // $dk1$, which is all of a formula: behind letters on the line no number is a factor
  const withDigits = [...parts.matchAll(/(?:\$|\\\()\s*([A-Za-z]{2,4}\d{1,2})\s*(?:\$|\\\))/g)].map((m) => m[1]);
  for (const run of new Set(withDigits)) if (withDigits.filter((o) => o === run).length > 1 || [...texts].some((text) => new RegExp(`(?:\\\\\\\\|\\\\[a-z]+|\\n)\\s*(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))\\s*&\\s*\\p{Lu}\\p{L}+`, 'u').test(text))) add(run, 'given');
  // B52^* beside \text{B52}
  for (const [, run] of parts.matchAll(/\\(?:text|mathrm|textrm)\s*\{\s*([A-Z][A-Za-z]{0,2}\d{2,4})\s*\}/g)) if (new RegExp(`(?<![A-Za-z\\\\{])${run}(?!\\d)`).test(parts)) add(run, 'given');
  // \newcommand{\PB}{PB}: what the author has a command for is one thing. In an upright face it is one there, and typed without the command in an index
  for (const [name, { body, count: holes }] of source.definitions()) {
    if (!used.has(name)) continue;
    const [, faces, run] = /^((?:[\s{]|\\(?:ensuremath|mathrm|text|textrm|operatorname|rm|mathit|mathsf|mathop|opname)\*?(?![A-Za-z]))*)([A-Za-z]{2,5})[}\s]*(?:\\(?:no)?limits)?[}\s]*$/.exec(holes ? '' : body || '') || [];
    if (run && isPair(run) && !/\\/.test(faces)) add(run, 'given');
    else if (run && isPair(run) && below.has(run)) addBelow(run, 'set');
    const own = /^[{\s]*([A-Za-z]{2,5})\}?\s*(?:_\s*(?:\{\s*)?#1[}\s]*|\(\s*#1\s*\)[}\s]*)$/.exec(holes === 1 ? body || '' : '')?.[1];
    if (own && isPair(own) && own.toLowerCase() === name.toLowerCase()) add(own, 'given', apart(own) > 0 && new RegExp(`(?<![A-Za-z\\\\])${own}(?![A-Za-z])`).test(parts) && 'words'); // {id}_{#1} has it in a group of its own
  }
  // \DeclareMathOperator{\res}{res}, and res(\bar a) typed without the command
  for (const text of texts) for (const [, run] of text.matchAll(/\\DeclareMathOperator\*?\s*(?:\{\s*)?\\[A-Za-z]+\s*(?:\}\s*)?\{\s*([A-Za-z]{3,})\s*\}/g)) if (calls.has(run)) add(run, 'given');
  // X \to Alg_K of the algebras: a capital and two small letters with an index, as a word of the text begins again and again
  for (const run of scripted.keys()) if (/^[A-Z][a-z]{2}$/.test(run) && !names.has(run) && [...words].filter(([w]) => w.length > 5 && w.startsWith(run.toLowerCase())).reduce((n, [, m]) => n + m, 0) > 3) add(run, 'called');
  // Dec(Z) of a decoder: a word of the paper begins so again and again, or is that
  for (const run of calls) if (/^[A-Z][a-z]{2,}$/.test(run) && /[aeiouy]/.test(run) && apart(run) < run.length && (words.get(run.toLowerCase()) > 1 || [...words].filter(([w]) => w.length > run.length + 1 && w.startsWith(run.toLowerCase())).reduce((n, [, m]) => n + m, 0) > 1)) add(run, 'called');
  if (/\\(?:stackrel|overset|mathrel)\s*\{[^{}]*(?<![A-Za-z])iid(?![A-Za-z])/.test(parts)) add('iid', 'set');
  // I + II + III and (I) + (II): the parts of a sum by their number. A lone II is not enough, nor is one in an index beside a_{IJ}
  for (const [two, three, four] of [['II', 'III', 'IV'], ['ii', 'iii', 'iv']]) {
    if (!runs.has(two) || below.has(two) || (!runs.has(three) && !(/\(\s*I\s*\)/.test(parts) && /\(\s*(?:\\\w+\s*\{\s*)?II\s*(?:\}\s*)?\)/.test(parts)))) continue;
    add(two, 'given');
    if (runs.has(three)) add(three, 'given');
    if (runs.has(four) && runs.has(three)) add(four, 'given', !new RegExp(`[(+]\\s*${four}\\s*[)+]`).test(parts) && 'words');
  }
  // dSt_K and dSch_K of "derived stacks" and "derived schemes"; Grp_∞ of groupoids
  if (words.has('derived')) for (const run of runs.keys()) if (scripted.has(run) && /^d[A-Z][a-z]{1,3}$/.test(run) && [...words].some(([w, n]) => w.length > 5 && n > 1 && w.startsWith(run.slice(1).toLowerCase()))) add(run, 'called', apart(run) > 0 && 'words');
  if (scripted.has('Grp') && [...words.keys()].some((w) => /^groupoids?$/.test(w))) add('Grp', 'called', 'words');
  // S^n × dS_m, the space of de Sitter; dS under an integral is a piece of a surface
  if (runs.has('dS') && words.has('sitter') && /(?:\$|\\times(?![A-Za-z])|\\subset(?![A-Za-z])|\\to(?![A-Za-z]))\s*(?:-\s*)?dS\s*_/.test(parts) && !/\\o?i{0,3}nt(?![A-Za-z])[^$]*?(?<![A-Za-z\\])dS/.test(parts)) add('dS', 'called', 'words');
  // AC_{loc}: functions that are absolutely continuous near each point
  if (new RegExp('(?<![A-Za-z\\\\])AC\\s*_\\s*(?:\\{\\s*)?(?:\\\\\\w+\\s*(?:\\{\\s*)?)?loc').test(typed) && words.has('absolutely')) add('AC', 'called', 'words');
  for (const run of runs.keys()) {
    // "a $BK$-metric is flat", « une métrique $BK$ », never otherwise: no group ring, whose modules are KG-modules
    if (/^[A-Z]{2}$/.test(run) && isAlwaysSolo(run) && !below.has(run) && runs.get(run) > 1) {
      const all = texts.flatMap((text) => [...text.matchAll(new RegExp(`(${OF_KIND}\\s+)?(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))(-)?(${KIND})?`, 'giu'))]).filter(([whole]) => whole.includes(run));
      if (all.length && all.every(([, noun, hyphen]) => noun || hyphen) && all.some(([, noun, hyphen, kind]) => noun || (hyphen && kind))) add(run, 'called');
    }
    // "the halves of the warm flour are denoted by $WF_{1,in}$"
    if (/^[A-Z]{2}$/.test(run) && scripted.has(run) && !names.has(run) && [...pairs.keys()].some((pair) => initials(pair.split(' '), run)) && texts.some((text) => new RegExp(`\\bdenot\\p{L}+(?:[^$.]|\\$[^$]{0,30}\\$){0,90}\\bby\\s+(?:\\$|\\\\\\()\\s*${run}\\s*_`, 'u').test(text))) add(run, 'called', 'words');
  }
  // V_{ct}, of the counterterms
  if (below.has('ct') && [...words.keys()].some((w) => /^counter-?terms?$/.test(w))) add('ct', 'called', 'index');
  // Q_{i,nq} beside Q_{i,q}: what is not q, where q is a label itself and stands nowhere on the line
  for (const [, base, first, run] of typed.matchAll(/((?:\\[A-Za-z]+\s*\{\s*)?[A-Za-z])\s*(?:\}\s*)?_\s*\{\s*(\w+)\s*,\s*(n[a-z])\s*\}/g)) {
    const isBeside = new RegExp(`${base.replace(/[\\{}]/g, '\\$&')}\\s*(?:\\}\\s*)?_\\s*\\{\\s*${first}\\s*,\\s*${run[1]}\\s*\\}`).test(typed);
    if (isBeside && runs.has(run) && !new RegExp(`(?<![A-Za-z\\\\])${run[1]}(?![A-Za-z])`).test(typed.replace(/_\s*\{[^{}]*\}/g, ' '))) add(run, 'label', 'index');
  }
  // \mathrm{BL^t} of the "Brick Layers (BLs)"
  for (const [, run] of parts.matchAll(/\\(?:mathrm|text|textrm)\s*\{\s*([A-Z]{2})\s*[\^_]/g)) if (texts.some((text) => new RegExp(`[\\p{L}}]\\s*\\(\\s*(?:\\\\\\w+\\s*\\{\\s*)?${run}s?\\s*(?:\\}\\s*)?\\)`, 'u').test(text))) add(run, 'set', runs.has(run) && 'words');
  // CH{x : …}, the convex hull
  if (words.has('hull') && (words.has('convex') || !/enveloppe|envolvente|hulle/.test([...words.keys()].join(' '))) && /(?<![A-Za-z\\])CH\s*(?:\\left\s*)?(?:\\\{|\()/.test(parts)) add('CH', 'called');
  for (const run of runs.keys()) {
    // HP_*(A) beside "periodic", rk(M) beside "rank"
    if (KNOWN[run] && (calls.has(run) || (scripted.has(run) && /^[A-Z]/.test(run))) && [...words.keys()].some((w) => KNOWN[run].test(w))) add(run, 'called', apart(run) > 0 && 'words');
    // PG(2, q), the plane over a field of q
    if (/^[PA]G$/.test(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*(?:\\}\\s*)?\\(\\s*(?:\\d|[nkdrm])\\s*,\\s*(?:q|p|\\d)(?![A-Za-z])`).test(typed)) add(run, 'group', apart(run) > 0 && 'words');
    // CAlg, of algebras
    const tail = /^[A-Z]{1,2}([A-Z][a-z]{2,})$/.exec(run)?.[1].toLowerCase();
    if (tail && [...words.keys()].some((w) => w.length > 5 && w.startsWith(tail)) && runs.get(run) > 2) add(run, 'called');
    // the calculus $LK$: always all of a formula, and K stands nowhere by itself. In TM and BG it does: something is made of it
    if (/^[A-Z]{2}$/.test(run) && isPair(run) && !follows(run) && runs.get(run) > 2 && !below.has(run) && alone.has(run[0]) && !alone.has(run[1]) && isAlwaysSolo(run) && ![...runs.keys()].some((o) => o !== run && o.includes(run[1]))) add(run, 'key');
  }
  // "denote by $ABS$ the function", "by $AG_i$ the version of $G_i$": nobody names a product so, but a bundle, a space or an edge of letters each with its own meaning
  for (const text of texts) for (const [, run, index, words] of text.matchAll(/\b(?:[Dd]enoted?\s+by|[Oo]n\s+note|[Nn]otons|[Oo]n\s+designe\s+par|[Dd]esignons\s+par|[Dd]enot(?:amos|a|aremos)(?:\s+(?:por|con))?|(?:[Dd]enotiamo|[Ii]ndichiamo)\s+con|[Bb]ezeichne[nt]?(?:\s+wir)?\s+mit)\s+(?:\$|\\\()\s*([A-Z]{2,4})\s*(?:(_\s*(?:\{\s*)?[\w,]+\s*\}?)\s*)?(?:\$|\\\))\s+(?:the|an?|les?|la|une?|el|los|las|una?|il|lo|gli|os?|uma?|die|der|das|den|eine?n?)\s+((?:[\p{L}-]+\s+){1,3})/gu)) {
    if (!isPair(run) || follows(run) || (run.length === 2 && (!index || /^[TBELPSCDKM]/.test(run))) || /^[A-F]+$/.test(run) || /\b(?:tangent|cotangent|normal|vector|classifying|bundle|space|segment|edge|line|arc|path|product|triangle|angle|side|composition|composite|group|algebra|matrix|set|fibre|fibrado|bundel|espace|espacio|raum|arete|arista|kante|droite|recta|gerade|arc|bogen|produit|producto|produkt|composee|compuesta|verkettung|groupe|grupo|gruppe|algebre|matrice|matriz|ensemble|conjunto|menge|cote|lado|seite|dreieck|angulo|winkel|chemin|camino|weg|spazio|fibrato|retta|reta|segmento|prodotto|produto|gruppo|insieme|lato|angolo|triangolo|cammino|caminho|espaco)/i.test(words)) continue;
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
  const isUprightSomewhere = (run) => upright.has(run) || new RegExp(`\\\\(?:mathrm|text|textrm|operatorname|mathsf)\\*?\\s*\\{\\s*${run}\\s*\\}|\\\\rm\\s+${run}(?![A-Za-z])`).test(typed);
  for (const run of short) {
    if ((inText.get(run) || 0) > 1 && apart(run) < run.length) add(run, 'prose', run.length === 2 && apart(run) > 0 && below.has(run) && 'words');
    if (/^[A-Z]{2,4}$/.test(run) && inText.has(run) && isAlwaysSolo(run)) add(run, 'prose');
    if (run.length > 1 && below.has(run) && (inText.get(run) || 0) > 2) addBelow(run, 'prose');
    // ν_{OU} of an OU process, though O and U are letters of the paper as well
    if (/^[A-Z]{2,4}$/.test(run) && !names.has(run) && below.get(run) === runs.get(run) && (inText.get(run) || 0) > 1 && ![...run].every((c) => counts.has(c)) && !below.has([...run].reverse().join(''))) add(run, 'prose', 'index');
    // C_{ols} beside "the OLS error"
    if (/^[a-z]{3}$/.test(run) && below.has(run) && inText.has(run.toUpperCase()) && !PLACES.test(run)) addBelow(run, 'prose');
    // $KA < 2$, upright elsewhere and in the text again and again
    if (/^[A-Z]{2,4}$/.test(run) && upright.has(run) && (inText.get(run) || 0) > 2 && !isBesideItsLetters(run)) add(run, 'prose');
    if (/^[A-Z][a-z]$/.test(run) && upright.has(run) && (apart(run) < 2 || !isBesideItsLetters(run))) add(run, 'set');
    // Re(z), typed so beside an \Im
    if (/^(Re|Im)$/.test(run) && calls.has(run) && (['Re', 'Im'].some((w) => w !== run && (upright.has(w) || calls.has(w))))) add(run, 'set');
    if (GROUPS.test(run) && calls.has(run) && isOnGroups) add(run, 'group');
    // SU(3) and SL(n, \RR) tell it by what they hold
    else if (GROUPS.test(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*(?:\\}\\s*)?\\(\\s*(?:[2-9]|1\\d|[nNdD](?:_\\{?\\w\\}?)?)\\s*(?:,[^()]{1,16})?\\)`).test(typed)) add(run, 'group', apart(run) > 0 && 'words');
    // SL_2(\mathbb{R}), GL_n(k): the size below, and a field or a ring behind it
    else if (/^P?[GS]L$|^P?S?[OU]$|^P?GU$|^Sp$/.test(run) && run.length > 1 && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*(?:\\}\\s*)?_\\s*(?:\\{\\s*)?(?:\\d{1,2}|[nmNdrg]|2[nmg])\\s*(?:\\}\\s*)?\\(\\s*(?:[A-Z]|[kq]|\\\\(?:R|C|Z|Q|F|K|N|A|RR|CC|ZZ|QQ|FF|IR|bbR|bR|bC|mathbb|mathbf|Bbb|mathcal|mathfrak|bbC|bbZ|bbF|bbQ)(?![A-Za-z]))`).test(typed)) add(run, 'group', apart(run) > 0 && 'words');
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
  // c_{add} and c_{mul} of an addition and a multiplication, and then c_{cadd}: two beginnings of words below one letter are no indices
  const begins = (run) => run.length > 2 && /^[a-z]+$/.test(run) && /[aeiouy]/.test(run) && !SMALL.test(run) && ![...run].every((c) => counts.has(c)) && [...words.keys()].some((w) => w.length > run.length + 2 && w.startsWith(run));
  for (const own of siblings.values()) {
    const all = [...own].filter(begins);
    if (all.length > 1 && !all.every((run) => PLACES.test(run))) for (const run of own) if (all.includes(run) || all.includes(run.slice(1))) addBelow(run, 'label');
    // c_{cadd} beside c_{cmul}, where the first letter says of what
    const behind = [...own].filter((run) => run.length > 3 && !begins(run) && begins(run.slice(1)));
    if (behind.length > 1 && new Set(behind.map((run) => run[0])).size === 1 && new Set(behind.map((run) => run[1])).size > 1) for (const run of behind) addBelow(run, 'label');
  }
  for (const run of labels) if (!names.has(run)) add(run, 'label', 'index');
  for (const [run, why] of names) if (why === 'label' && isJoining(run)) { names.delete(run); onlyBelow.delete(run); }
  // "where $HZ_i$ represents the $i$-th brick tile", beside Y_{hz}
  for (const run of scripted.keys()) if (/^[A-Z]{2}$/.test(run) && scripted.has(run) && names.has(run.toLowerCase()) && texts.some((text) => new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*_[^$]{1,20}(?:\\$|\\\\\\))\\s+${IS}\\s+${ARTICLE}\\s`).test(text))) add(run, 'called', 'words');
  // "where $Th$ is a clipping threshold": letters that begin the word the sentence says they are
  for (const text of texts) for (const [, run, list] of text.matchAll(new RegExp(`(?:\\$|\\\\\\()\\s*([A-Z][a-z]{1,2})\\s*(?:\\$|\\\\\\))\\s+${IS}\\s+${ARTICLE}\\s+((?:\\p{L}+[\\s-]+){0,3}\\p{L}+)`, 'gu'))) if (isPair(run) && !names.has(run) && list.split(/[\s-]+/).some((w) => w.length > 5 && w.toLowerCase().startsWith(run.toLowerCase()))) add(run, 'called');
  // $^{12}Be$ of a paper that has $^{12}$Be: an element, though typed as B times e
  for (const [, run] of typed.matchAll(/(?<![A-Za-z}])\s*\^\s*\{?\s*\d{1,3}\s*\}?\s*([A-Z][a-z])(?![A-Za-z])/g)) if (isPair(run) && !names.has(run) && texts.some((text) => new RegExp(`\\^\\s*\\{?\\s*\\d{1,3}\\s*\\}?\\s*(?:\\$|\\\\\\))\\s*${run}(?![a-z])`).test(text))) add(run, 'set');
  // 3 \pm std of a standard deviation, id: X → X, Im(s) of a half-plane, and pr_j of a projection
  const speaks = (is) => [...words.keys()].some((w) => is.test(w));
  if (runs.has('std') && (words.has('std') || (words.has('standard') && speaks(/^deviations?$/)))) add('std', 'set');
  if (runs.has('id') && !names.has('id') && /(?<![A-Za-z\\])id\s*(?:_\s*(?:\{[^{}]{1,12}\}|\w)\s*)?(?::|\\colon(?![A-Za-z]))\s*(\\?[A-Za-z]+)[^$]{0,12}?\\(?:to|rightarrow|longrightarrow)(?![A-Za-z])\s*\1(?![A-Za-z])/.test(typed)) add('id', 'set', apart('id') > 0 && 'words');
  for (const [run, is] of [['Im', /^(?:imaginary|half-?planes?|imaginaires?|imaginari[oa]s?|imaginar|demi-plan)$/], ['Re', /^(?:half-?planes?|reelles?|reales?|realteil)$/]]) if (runs.has(run) && !names.has(run) && new RegExp(`(?<![A-Za-z\\\\])${run}\\s*(?:\\\\left\\s*)?\\(\\s*(?:[a-z]|\\\\[a-z]+)\\s*(?:_\\s*(?:\\w|\\{\\w+\\})\\s*)?(?:\\\\right\\s*)?\\)`).test(typed) && (speaks(is) || pairs.has('half plane'))) add(run, 'set');
  /** Whether the last letter of a run stands by itself elsewhere with the index that the run has: r_l beside tr_l, t times r_l. */
  const isFactor = (run, index) => new RegExp(`(?<![A-Za-z\\\\])${run.at(-1)}\\s*_\\s*(?:\\{\\s*)?${escaped(index)}(?![A-Za-z])`).test(typed);
  const indicesOf = (run) => [...new Set([...typed.matchAll(new RegExp(`(?<![A-Za-z\\\\])${run}\\s*_\\s*(?:\\{\\s*)?(\\w+)(?!\\s*[(])`, 'g'))].map((m) => m[1]))];
  const PROJECTION = 'proje(?:c|k)tions?|projecteurs?|projektionen|proyecci[oó]n(?:es)?|proiezion[ei]|proje(?:ção|ções|cao|coes)';
  // "the projections $pr_j : X \to Y$" says what it is, whatever r_j is besides
  const isProjection = scripted.has('pr') && speaks(new RegExp(`^(?:${PROJECTION})$`, 'i')) && (/(?<![A-Za-z\\])pr\s*(?:_\s*(?:\{[^{}]{1,12}\}|\w)\s*)?(?::(?!=)|\\colon(?![A-Za-z]))[^$]{1,60}?\\(?:to|rightarrow|longrightarrow|twoheadrightarrow)(?![A-Za-z])/.test(parts) || texts.some((text) => new RegExp(`(?<!\\p{L})(?:${PROJECTION})[\\s~]+(?:\\p{L}+[\\s~]+)?(?:\\$|\\\\\\()\\s*pr\\s*[_^]`, 'iu').test(text)));
  if (scripted.has('pr') && (isProjection || (!names.has('pr') && speaks(/^(?:projections?|projecteurs?|proyeccion(?:es)?|proiezion[ei]|projektion(?:en)?)$/) && !indicesOf('pr').some((index) => isFactor('pr', index))))) add('pr', 'called', apart('pr') > 0 && 'words');
  // of HH_p beside H_p nothing is learnt, and id_A stays whatever d_A is
  found.factors = new Set([...names.keys()].filter((run) => /^[a-z]{2}$/.test(run) && run !== 'id' && !(run === 'pr' && isProjection) && scripted.has(run) && alone.has(run[0])).flatMap((run) => indicesOf(run).filter((index) => isFactor(run, index)).map((index) => `${run} ${index}`)));
  // q_{id} of the unit i and the variable d, though id(x) is the identity
  found.counted = new Set([...onlyBelow.keys()].filter((run) => /^(?:id|tr|ad)$/.test(run) && names.get(run) !== 'label' && [...run].every((c) => counts.has(c))));
  // bot(f) of a paper that has T_\mathrm{bot} too
  for (const run of calls) if (/^[a-z]{3,}$/.test(run) && !names.has(run) && isPair(run) && !follows(run) && new RegExp(`\\\\(?:text|textrm|mathrm|operatorname)\\*?\\s*\\{\\s*${run}\\s*\\}`).test(parts)) add(run, 'set');
  // KHH_* beside HH_*, and BSL_3 of a classifying stack: the letter before a name may be one of its own, a duality D of HH, and the name behind it is one
  found.behindLetter = new Set([...runs.keys()].filter((run) => /^[A-Z]{3,4}$/.test(run) && !names.has(run) && (scripted.has(run) || calls.has(run)) && ((names.get(run.slice(1)) === 'called' && !onlyBelow.has(run.slice(1))) || (/^B(?:P?[GS]L|P?SU|P?SO|P?GU)$/.test(run) && words.has('classifying')))));
  // sell(b) at an arrow of a diagram, of a paper that has \mathrm{sell} besides
  for (const run of source.runsInDiagrams()) if (/^[a-z]{3,}$/.test(run) && !names.has(run) && !follows(run) && new RegExp(`\\\\(?:text|textrm|mathrm|operatorname)\\*?\\s*\\{\\s*${run}\\s*\\}`).test(parts)) add(run, 'set');
  // Q_{brw} beside Q_{ven} of a vent: what stands below the letter of a name of three letters is one too, where two of its letters or more count nothing, and no other index has them in another order
  const inOrder = (run) => [...run].sort().join('');
  const orders = new Map();
  for (const run of below.keys()) orders.set(inOrder(run), (orders.get(inOrder(run)) || 0) + 1);
  const hanging = new Map();
  for (const [, base, index] of typed.matchAll(/(\\[A-Za-z]+|[A-Za-z])\s*\}?\s*_\s*\{([^{}$]{2,30})\}/g)) for (const piece of index.split(',')) { const run = piece.trim(); if (/^[a-z]{2,}$/.test(run)) hanging.set(base, (hanging.get(base) || new Set()).add(run)); }
  for (const own of hanging.values()) if ([...own].some((run) => run.length > 2 && /^[a-z]+$/.test(run) && !SMALL.test(run) && (names.has(run) || words.get(run) > 1))) for (const run of own) if (/^[a-z]{3}$/.test(run) && isPair(run) && !names.has(run) && !follows(run) && below.get(run) === runs.get(run) && orders.get(inOrder(run)) === 1 && ![...below.keys()].some((o) => o !== run && !names.has(o) && [...run].filter((c) => o.includes(c)).length > 1) && new Set([...run].filter((c) => !counts.has(c))).size > 1) add(run, 'sister', 'index');
  // of J_V, J_{VA} and J_{AVV} the VA is no name, as its neighbours are none
  for (const own of siblings.values()) for (const run of own) if (/^(?:label|key|prose)$/.test(names.get(run)) && onlyBelow.has(run) && [...own].some((o) => o !== run && !names.has(o) && !((words.get(o.toLowerCase()) || 0) > 2) && [...o].some((c) => run.includes(c)))) { names.delete(run); onlyBelow.delete(run); }
  // what the text says of an index of two or three letters: the word it begins, or the words whose first letters it is, in the sentence it stands in
  const isOfMany = (run) => [...run].every((c) => counts.has(c)) || (run.length === 2 && run[0] !== run[1] && below.has(run[1] + run[0]));
  const longer = [...words].filter(([w]) => w.length > 5);
  const beginning = (run) => longer.filter(([w]) => w.startsWith(run) || new RegExp(`^(?:semi|quasi|pseudo|non)${run}`).test(w)).reduce((n, [, m]) => n + m, 0);
  const initialsIn = new Map();
  for (const text of texts) for (const sentence of sentencesIn(withMarks(text))) {
    const first = sentence.words.filter((w) => w === null || !(SMALL.test(w) || STOP.test(w))).map((w) => (w === null ? '|' : w[0])).join('');
    for (const run of sentence.below) if (/^[a-z]{2,3}$/.test(run) && first.includes(run)) count(initialsIn, run);
  }
  const isNameBelow = (run) => run.length > 2 && !SMALL.test(run) && (names.has(run) || /^(?:cris|max|min|tot|total|eff|kin|pot|crit|loc|reg|ref|obs|log|rig|sing|sep|rel|train|test|real|fake|rec|gen|adv)$/.test(run) || [...words.keys()].some((w) => w.length > run.length + 2 && w.startsWith(run)));
  // twice: P_{wt} of the wall top, once in its sentence, beside a P_{bh} that is a name by then
  for (const [run, n] of [...below, ...below]) {
    const owners = [...hanging.values()].filter((own) => own.has(run));
    const besideNames = owners.some((own) => [...own].some((o) => o !== run && isNameBelow(o)));
    // C_{per} of the perceptual cost and C_{all}, beside C_{sem}: no small words there
    const isSmallName = run.length === 3 && besideNames && (run === 'all' || beginning(run) > 0);
    // R_{st} of what is semistable, beside R_{cris} or where s and t are nothing by themselves
    const isStable = run === 'st' && (besideNames || ![...run].some((c) => counts.has(c) || alone.has(c)));
    if (names.has(run) || n !== runs.get(run) || !/^[a-z]{2,3}$/.test(run) || (run !== 'eq' && !isSmallName && SMALL.test(run)) || (run.length === 2 && !isStable && NEVER.test(run)) || isOfMany(run) || (follows(run) && !isStable && !isSmallName && run[0] !== run[1])) continue;
    // y_{sit} beside y_{it}
    if (owners.some((own) => [...own].some((o) => o !== run && o.length < run.length && !names.has(o) && [...o].every((c) => run.includes(c)) && beginning(o) < 2 && !initialsIn.get(o)))) continue;
    const isFree = ![...run].some((c) => counts.has(c) || alone.has(c));
    const times = initialsIn.get(run) || 0;
    const besidePairs = owners.some((own) => [...own].some((o) => o !== run && o.length === 2 && names.has(o) && below.get(o) === runs.get(o)));
    if (times > (run.length > 2 || besideNames || besidePairs ? 0 : 1)) add(run, 'sister', 'index');
    else if (isSmallName || (run[0] !== run[1] && beginning(run) > 1 && (besideNames || (isFree && n > 1 && beginning(run) > 2) || (owners.length > 1 && beginning(run) > 2 && ![...run].every((c) => alone.has(c)) && ![...run].some((c) => counts.has(c)))))) add(run, 'sister', 'index');
  }
  // x_{CMR} beside x_{SMR}, a name; x_{ctr} beside x_{reg}, where the text has "control" or "central"; and k_{spring}, which can be spoken
  const isOneApart = (run, o) => o.length === run.length && /^[a-z]+$/.test(o) === /^[a-z]+$/.test(run) && [...run].filter((c, i) => c !== o[i]).length === 1;
  const isOpenBelow = (run) => /^(?:[a-z]{3,}|[A-Z]{3,5})$/.test(run) && !NEVER.test(run) && !SMALL.test(run) && !names.has(run) && below.get(run) === runs.get(run) && !follows(run) && !PLACES.test(run) && orders.get(inOrder(run)) === 1 && !/abc|bcd|def|efg|hij|ijk|jkl|klm|lmn|mnp|npq|pqr|qrs|rst|stu|tuv|uvw|xyz/i.test(run);
  // three consonants in a row at most, and a vowel in every four letters
  const isSpoken = (run) => run.length > 5 && /^[a-z]+$/.test(run) && /[aeiou].*[a-z]/.test(run) && !/[^aeiouy]{4}|[aeiouy]{4}|[jq][^u]|(.)\1\1/.test(run);
  for (const own of siblings.values()) for (const run of [...own].filter(isOpenBelow)) {
    const told = [...own].filter((o) => o !== run && o.length > 2 && (names.has(o) || begins(o)));
    if (told.some((o) => isOneApart(run, o) && (names.has(o) || o[0] !== run[0])) || (told.length && run.length < 6 && /^[a-z]+$/.test(run) && [...words.keys()].some((w) => w.length > 5 && beginsThrough(w, run))) || isSpoken(run)) add(run, 'sister', 'index');
  }
  for (const own of hanging.values()) for (const run of own) if (/^n[a-z]{2,}$/.test(run) && !names.has(run) && own.has(run.slice(1)) && names.has(run.slice(1)) && isPair(run)) add(run, 'sister', 'index');
  // c_{cadd} beside c_{add}, whatever the text says of it
  for (const own of hanging.values()) for (const run of own) if (run.length > 3 && !names.has(run) && own.has(run.slice(1)) && (names.has(run.slice(1)) || words.has(run.slice(1))) && isPair(run)) add(run, 'sister', 'index');
  // U \preceq_{br} V: nothing counts below such a sign
  for (const [, run] of typed.matchAll(/\\(?:[lg]eq?(?:slant)?|(?:sub|sup)set(?:eq)?|cong|simeq|sim|approx|equiv|(?:prec|succ)(?:eq)?|(?:un)?[lr]hd|triangleleft(?:eq)?|perp)(?![A-Za-z])\s*_\s*\{\s*([a-z]{2,4})\s*\}/g)) if (runs.has(run) && !names.has(run) && !isOfMany(run) && !follows(run) && beginning(run) > 1) add(run, 'label', 'index');
  // m_{Pl} of Planck
  for (const [run, n] of below) if (/^[A-Z][a-z]$/.test(run) && !names.has(run) && n === runs.get(run) && !NEVER.test(run) && apart(run) < 2 && texts.some((text) => new RegExp(`(?<!\\p{L})${run}\\p{Ll}{3,}`, 'u').test(text)) && !ALL_LETTERS.test(run) && n > 1) add(run, 'label', 'index');
  // ν_{OU} of an Ornstein–Uhlenbeck process
  for (const [run, n] of below) if (/^[A-Z]{2}$/.test(run) && !names.has(run) && n === runs.get(run) && !isOfMany(run) && run[0] !== run[1] && texts.some((text) => new RegExp(`(?<!\\p{L})${run[0]}\\p{Ll}{3,}\\s*[-–]{1,3}\\s*${run[1]}\\p{Ll}{3,}`, 'u').test(text))) add(run, 'label', 'index');
  // x_{fp} beside x_{pf}: places, whatever two words begin so
  for (const run of [...names.keys()]) if (run.length === 2 && below.get(run) === runs.get(run) && run[0] !== run[1] && below.has(run[1] + run[0]) && /^(?:label|called|sister)$/.test(names.get(run))) { names.delete(run); onlyBelow.delete(run); }
  // has(mossy): five letters and more, all that stands in the brackets, with one of them doubled as words have it
  for (const [, run] of typed.matchAll(/\(\s*([a-z]{5,12})\s*\)/g)) if (!names.has(run) && /[aeiouy]/.test(run) && /([bdfglmnprst])\1|ee|oo/.test(run) && new Set(run).size === run.length - 1 && !runs.has([...run].reverse().join(''))) add(run, 'given');
  // $BV$ functions, where B and V stand nowhere by themselves
  for (const [run, n] of runs) if (/^[A-Z]{2,3}$/.test(run) && !names.has(run) && isPair(run) && n > 2 && !apart(run) && !follows(run) && !runs.has([...run].reverse().join('')) && texts.some((text) => new RegExp(`(?:\\$|\\\\\\()\\s*${run}\\s*(?:\\$|\\\\\\))[\\s~]+(?:functions?|vector|fields?|spaces?|norms?|solutions?|estimates?|theory|class|regularity|bounds?|weights?)(?!\\p{L})`, 'u').test(text))) add(run, 'called');
  // $lb_i \le x \le ub_i$: of two bounds in one formula, told apart by one letter and with the same index, both are names
  for (const run of scripted.keys()) if (/^[a-z]{2,3}$/.test(run) && !names.has(run) && isPair(run) && !follows(run)) {
    const mate = [...names.keys()].find((o) => o !== run && o.length === run.length && scripted.has(o) && /^(?:called|scored|prose|given)$/.test(names.get(o)) && [...o].filter((c, i) => c !== run[i]).length === 1);
    if (mate && parts.split('\n').some((part) => [run, mate].every((w) => new RegExp(`(?<![A-Za-z])${w}\\s*_`).test(part)) && /\\leq?|<|\\in(?![A-Za-z])|\[/.test(part))) add(run, 'sister', apart(run) > 0 && 'words');
  }
  // KoB(\cdot), and IQT(QT(x)): what takes another one's value
  const FUNCTION_NAME = '(?<![A-Za-z\\\\])([A-Z][A-Za-z]{1,4})\\s*(?:\\\\left\\s*)?\\(\\s*';
  const nested = new Set([...parts.matchAll(new RegExp(`${FUNCTION_NAME}(?=${FUNCTION_NAME})`, 'g'))].flatMap((m) => [m[1], m[2]]));
  const ofDot = firstOf(new RegExp(`${FUNCTION_NAME}\\\\(?:cdot|bullet)\\s*\\)`, 'g'), parts);
  for (const run of new Set([...nested, ...ofDot])) if (!names.has(run) && isPair(run) && !(run.length > 1 && /^[A-Z]+$/.test(run) && new Set(run).size === 1) && (run.length > 2 || nested.has(run))) add(run, 'called', apart(run) > 0 && run.length === 2 && 'words');
  // "the $Ros$ algebra", by itself each time or before a sign
  for (const run of solo) if (/^[A-Z][a-z]{2,4}$/.test(run) && /[aeiouy]/.test(run) && !names.has(run) && isPair(run)) add(run, 'called');
  // $Au+Au$ collisions, and $Max_{a, b}(u)$
  for (const [, run] of parts.matchAll(/(?<![A-Za-z\\])([A-Z][a-z])\s*\+\s*\1(?![A-Za-z])/g)) if (!names.has(run) && texts.some((text) => new RegExp(`(?<![A-Za-z])${run}\\$?\\s*(?:\\+|-{1,2})\\s*\\$?${run}(?![a-z])`).test(text.replace(/\$[^$]*\$/g, ' ')) || new RegExp(`${run}\\s*\\+\\s*${run}\\s*\\$\\s*(?:collision|system|reaction|data)`).test(text))) add(run, 'given');
  for (const run of ['Max', 'Min', 'Sup', 'Inf', 'Arg']) if (scripted.has(run) || called.has(run)) add(run, 'given');
  // G_{in} beside G_{out}, unless x_{in} without an x_{out} is the in-th
  const basesOf = (run) => firstOf(new RegExp(`((?:[A-Za-z]|\\\\[A-Za-z]+)\\s*\\}?)\\s*[_^]\\s*\\{\\s*${run}\\s*\\}`, 'g'), typed);
  if (!names.has('in') && below.has('in')) {
    const [inner, outer, paired] = [basesOf('in'), basesOf('out'), firstOf(/((?:[A-Za-z]|\\[A-Za-z]+)\s*\}?)\s*[_^]\s*\{\s*(?!in\s*\})(?:[i-n]{2}|[^{}]*[i-n]\s*\)?\s*[+-][^{}]*)\s*\}/g, typed)];
    // W_{in} of an inflow, or of what goes in and out
    const isOfFlow = texts.some((text) => /(?<![A-Za-z])in(?:flows?|puts?|coming|lets?|going|ward|falling|jected|jection)(?![A-Za-z])|(?<![A-Za-z])in-?\s+(?:and|or)\s+out/i.test(text));
    // v_i = \sum_n a_i c_{in}: what is added up over n is no "in"
    const isAdded = parts.split('\n').some((part) => /\\(?:sum|prod)(?![A-Za-z])\s*(?:\\limits\s*)?_\s*(?:\{\s*)?n(?![A-Za-z])/.test(part) && /_\s*\{\s*in\s*\}/.test(part));
    if (inner.size && !isAdded && [...inner].every((base) => !paired.has(base) && (outer.has(base) || isOfFlow))) add('in', 'label', 'index');
  }
  // a high and a low part
  if (below.has('hi') && below.has('lo')) for (const run of ['hi', 'lo']) if (!names.has(run)) add(run, 'label', 'index');
  // s_{I/II} of the phases I and II
  for (const [, run] of typed.matchAll(/[_^]\s*\{\s*I\s*\/\s*(II)\s*\}/g)) if (!names.has(run) && inText.has(run)) add(run, 'given', 'index');
  for (const [run, why, place] of typedNames({ runs, below, called, scripted, names, typed, texts, words, formulas, parts, commands: source.definitions(), whole: source.own().map((file) => source.plainLines(file).join('\n')) })) add(run, why, place);
  // all that speaks for a name and against it, where nothing settled it alone
  const places = placesIn(texts.flatMap((text) => prosesIn(withMarks(text))));
  const setAsWord = firstOf(/\\(?:mathrm|text|textrm|textnormal|operatorname|mathsf|mathit)\*?\s*\{\s*([A-Za-z]{2,})\s*\}/g, `${typed}\n${parts}`);
  for (const run of [...upright, ...firstOf(/\\rm\s+([A-Za-z]{2,})(?![A-Za-z])/g, typed)]) setAsWord.add(run);
  // a b, a\,b and a \cdot b: what is typed apart once
  const parted = new Set();
  for (const [line] of parts.matchAll(/(?<![A-Za-z\\])[A-Za-z](?:(?:\s|~|\\[,;!: ]|\\(?:cdot|times)(?![A-Za-z]))+[A-Za-z](?![A-Za-z]))+/g)) {
    const own = line.replace(/\\(?:cdot|times)|[^A-Za-z]/g, '').slice(0, 40);
    for (let i = 0; i < own.length; i++) for (let n = 2; n < 6 && i + n <= own.length; n++) parted.add(own.slice(i, i + n));
  }
  const scored = { isGivenValue, runs, below, called, alone, counts, names, words, inText, PLACES, places, setAsWord, parted, isBesideItsLetters, byPlace: byPlaceOf(runs),
    summed: firstOf(/\\(?:sum|prod|bigcup|bigoplus)\s*(?:\\limits\s*)?_\s*(?:\{\s*)?([A-Za-z])(?![A-Za-z])/g, parts),
    multiplied: firstOf(/\d\s*(?:\\[,;] *)?([A-Za-z]{2,})/g, typed) };
  // the dr of a drying time is no differential where it stands below, whatever it is on the line
  const isOnlyBelow = (run) => below.get(run) === runs.get(run) || (/^d[a-z]$/.test(run) && below.has(run));
  // what is set upright each time is a word without it
  const slanted = new Set(parts.replace(/\\(?:mathrm|text[a-z]*|operatorname|mathsf|mathbf|mathtt|mbox|hbox|label|ref|eqref|cite[a-z]*|tag|begin|end)\*?\s*\{[^{}]*\}|\{\s*\\(?:rm|sf|bf|tt|text[a-z]*)(?![A-Za-z])[^{}]*\}/g, ' ').replace(/\\[A-Za-z@]+/g, ' ').match(/[A-Za-z]{2,}/g) || []);
  // the om of \mathcal{H}om belongs to its capital
  const tails = firstOf(/\\(?:mathcal|mathscr|cal|scr)(?![A-Za-z])\s*(?:\{\s*)?[A-Z]\s*(?:\}|\s|\{|\\!|\\mathit|\\kern)*([a-z]+)/g, parts);
  // CO_2 and NH_3 are two elements
  const ofElements = firstOf(/(?<![A-Za-z\\])(CO|NO|CH|NH|SO|PO|HO|OH|CN|CF|HF|NF|SF|BF|SH)\s*_\s*(?:\{\s*)?[2-9]/g, typed);
  const open = [...short, ...[...runs.keys()].filter((run) => /^(?:d[a-ik-z]|st|nd|th|rd|or)$/.test(run) && isOnlyBelow(run))].filter((run) => !names.has(run) && slanted.has(run) && !tails.has(run) && !ofElements.has(run) && !(run === 'or' && isOnlyBelow(run) && !source.isAbroad() ? /^$/ : source.isAbroad() ? STOP : /^(?:of|in|on|to|by|an|at|as|is|or|so|no|do|am|if|it|we|be|he|us|my|me|up)$/).test(run) && (run === 'eq' || !SMALL.test(run)));
  // GK_i of the slots of a garden key beside \mathcal{GK}
  for (const run of found.script) if (runs.has(run) && !names.has(run) && isSpelledOut(source, run)) add(run, 'set');
  found.scores = new Map(open.map((run) => [run, weighName(run, scored)]));
  for (const [run, { sum, beside, reasons }] of found.scores) if (sum >= 2 && ((!NEVER.test(run) && run !== 'or') || beside >= (isOnlyBelow(run) ? 2.5 : 3))) add(run, 'scored', isOnlyBelow(run) ? 'index' : apart(run) > 0 && !(reasons[0]?.startsWith('initials') && isGivenValue(run)) && 'words');
  // \Theta_{nm} of the n-th and the m-th block in a paper with 300~$\mathrm{nm}$: one word below a letter only where the text has "(ab)" for it or the index itself is set upright
  for (const run of [...names.keys()]) if (PAIRS.test(run) && below.has(run) && names.get(run) !== 'set' && !(names.get(run) === 'called' && texts.some((text) => new RegExp(`\\(\\s*\\$?\\s*${run}\\s*\\$?\\s*\\)`).test(text))) && !new RegExp(`[_^]\\s*(?:\\{\\s*)?(?:\\\\(?:text|mathrm|textrm|rm)\\s*\\{|\\\\rm\\s)\\s*${run}\\s*\\}`).test(parts)) { names.delete(run); onlyBelow.delete(run); found.taken.add(run); }
  // not x_{id} and x_{od}, which the paper sets or explains as words: only what no proof but its look made a name
  for (const run of ofTwo) if (/^(?:set|prose|ordinal)$/.test(names.get(run))) found.places.delete(run); else { found.taken.add(run); names.delete(run); onlyBelow.delete(run); }
  found.products = new Set([...runs.keys()].filter((run) => isUnit(run) && !names.has(run) && apart(run) === run.length));
  found.doubts = doubtsIn(found.scores, names, runs, NEVER, (run) => scripted.has(run) || called.has(run) || below.get(run) === runs.get(run), (run) => setAsWord.has(run));
  return found;
}

/**
 * S_{uv} beside S_{\mathrm{uu}}, W_{\mathrm{kr}} = h_{\mathrm k} - h_{\mathrm r}, and C_{Ne} beside
 * C_{Ni} where N, e and i are indices each by itself: two places, whatever the two letters spell.
 */
function placesOfTwo(typed) {
  const found = new Set();
  const FACE = String.raw`(?:\\(?:mathrm|text|textrm|rm|mathit)(?![A-Za-z])\s*(?:\{\s*)?)?`;
  const pairs = [...typed.matchAll(new RegExp(String.raw`([A-Za-z])\s*\}?\s*_\s*\{\s*${FACE}([A-Za-z]{2})\s*\}`, 'g'))].map(([, base, run]) => `${base} ${run}`);
  const all = new Set(pairs);
  const counts = new Set([...typed.matchAll(new RegExp(String.raw`_\s*(?:\{\s*)?${FACE}([A-Za-z])(?![A-Za-z])`, 'g'))].map((m) => m[1]));
  // both sides of each difference: "kr" of W_{kr} = h_k - h_r
  const differences = new Set([...typed.matchAll(new RegExp(String.raw`_\s*\{\s*${FACE}([A-Za-z]{2})[\s}]*=\s*([A-Za-z])\s*\}?\s*_\s*(?:\{\s*)?${FACE}([A-Za-z])[\s}]*[-+]\s*([A-Za-z])\s*_\s*(?:\{\s*)?${FACE}([A-Za-z])(?![A-Za-z])`, 'g'))].filter(([, run, one, a, other, b]) => one === other && run === a + b).map((m) => m[1]));
  const upright = new Set([...typed.matchAll(/\\(?:mathrm|text|textrm|rm|operatorname)(?![A-Za-z])\s*(?:\{\s*)?([A-Za-z]{2})(?![A-Za-z])/g)].map((m) => m[1]));
  const kinds = new Map();
  for (const pair of all) if (/ [A-Z][a-z]$/.test(pair)) { const key = pair.slice(0, -1); kinds.set(key, [...(kinds.get(key) || []), pair.at(-1)]); }
  for (const pair of all) {
    const [base, one, other] = [pair[0], pair[2], pair[3]];
    if (one === other || ![one, other].every((c) => counts.has(c))) continue;
    const isDoubled = all.has(`${base} ${one}${one}`) || all.has(`${base} ${other}${other}`);
    const isOfKinds = (kinds.get(pair.slice(0, -1)) || []).filter((c) => counts.has(c)).length > 1;
    // what stands upright as one word is one, unless the paper takes it apart itself
    if (differences.has(one + other) || ((isDoubled || isOfKinds) && !upright.has(one + other))) { found.add(one + other); for (const c of [one, other]) if (all.has(`${base} ${c}${c}`)) found.add(c + c); }
  }
  return found;
}

/**
 * Weighs every other run that stands side by side in a formula, after all the rules: a name where
 * nearly all speaks for it, a question for the author where much does (namepoints.js).
 */
function weighRest(source, found) {
  const { names, below } = found;
  const taken = found.taken || new Set();
  const doubts = (found.doubts ||= new Map());
  const evidence = gatherEvidence(source, new Map(names));
  // that letters stand nowhere else tells nothing in a text of a page or two
  if (evidence.words < 1500) return found;
  // each run is held against all others: no paper has so many
  if (evidence.runs.size > 800) return found;
  const weighed = new Map();
  // N\log N typed by letters, the triangle DEF, and the om of \mathcal{H}om
  const isNone = (run, at) => /^[A-Za-z]+(?:log|ln|exp|sin|cos|tan|max|min)[A-Za-z]$|^[a-zA-Z](?:log|exp|sin|cos|tan)$/.test(run) || at.some((x) => /\\(?:big)?triangle(?:up)?\s*$|\\angle\s*$|\\(?:mathcal|mathscr|mathfrak|cal|scr)(?![A-Za-z])[\s{]*[A-Z]?[\s}]*$/.test(x.before));
  for (const { run, place, at } of evidence.runs.values()) {
    // what a rule took for a name though nearly all speaks against it
    if (names.has(run) && below.get(run) !== 'words' && run.length === 2 && !doubts.has(run) && at.every((x) => x.face === 'italic' && !x.isJoined)) {
      const points = pointsOf(evidence.of(run, place));
      if (points <= -2) doubts.set(run, { points, times: at.length, doubt: 0.1 });
    }
    if (run.length > 12 || names.has(run) || taken.has(run) || /^(?:d[A-Za-z])+$/.test(run) || (NEVER.test(run) && !(run === 'th' && place === 'above')) || 2 * at.filter((x) => x.face !== 'italic').length >= at.length || isNone(run, at) || found.behindLetter?.has(run) || source.isWord(run)) continue;
    const kinds = evidence.of(run, place);
    weighed.set(run, [...(weighed.get(run) || []), { place, points: pointsOf(kinds), times: at.length, isKnown: kinds.some((kind) => /^(?:a function|a unit|an element|a group)/.test(kind)) }]);
  }
  for (const [run, places] of weighed) {
    const sure = places.filter((x) => x.points >= NAME).map((x) => x.place);
    if (sure.length) {
      names.set(run, 'weighed');
      if (!sure.includes('line')) below.set(run, sure.includes('call') ? 'words' : 'index');
      // no proof: a pair that is nothing known is a question too, behind all that is told letter by letter
      if (run.length === 2 && !places.some((x) => x.isKnown)) doubts.set(run, { points: Math.max(...places.map((x) => x.points)), times: places.reduce((n, x) => n + x.times, 0), doubt: 0.02 });
      else doubts.delete(run);
      continue;
    }
    const points = Math.max(...places.map((x) => x.points));
    const doubt = 1 / (1 + Math.exp(0.5 - points)); // the share of names among such runs, as the readers judged them
    if (points >= DOUBT && !(doubts.get(run)?.doubt >= doubt)) doubts.set(run, { points, times: places.reduce((n, x) => n + x.times, 0), doubt, isApart: true });
  }
  return found;
}

module.exports = { weighRest, namesIn, withoutAccents, withoutMarks };
