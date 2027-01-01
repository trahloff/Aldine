/**
 * The English title in an entry of a list of references. An entry is names, a
 * title, a journal and a year: its names have small words of any language, "de
 * Souza", and its journal another language than the title. So the title alone
 * is asked, and a doubtful one stays as it is: told by the wrong voice a title
 * is worse than one told by the voice of the paper.
 */
const { ALL_WORDS } = require('./languages.js');

const listOf = (tag) => ALL_WORDS.find(([name]) => name.slice(0, 2) === tag.slice(0, 2))?.[1];
const others = ALL_WORDS.filter(([tag]) => !tag.startsWith('en'));

/** Words of titles that none of the other languages has in this form; what stands in names of journals alone is not here. */
const CONTENT = new Set(`absorption abstract advances adversarial algebraic algorithm algorithms analysis approach approaches asymptotic atomic
automated automatic aware bank banks based behavior behaviour between binary biology black bodies body boson bosons boundary
bounded bounds brain breaking bundles categories category cells challenges changes charged chemical chemistry children
cities climate clinical cohomology computers computing conjecture conjectures continuous controlled cosmological cost costs
counting credit curves dark decision decisions deep detection development discrete disease distances distributed driven
duality dynamical dynamics early econometric economic economics education effect effects efficient eigenvalues
electromagnetic electronic elliptic emission employment energy engineering equations equilibrium error errors essay essays
estimates evidence factors families family fast fault field fields firm firms flow flows fluid fluids forms foundations
functions galactic galaxies galaxy gauge gender generative genetic genome geometry graphs gravity groups growth handbook
harmonic health heat high higher history hole holes homology homotopy human humans ideals imaging income inequality informed
integer integers interaction interactions introduction knowledge labor labour languages lattice lattices learning lectures
lemma level levels libraries library light liquid liquids low lunar magnetic making manifolds map mapping maps market
markets matrices matrix matter measurements measures mechanical mechanics medical medicine memory men methods minerals
mining models modern molecular monetary named network networks neural neutron nonlinear nuclear number numbers objects
operators optimization overview parallel particle particles patients planetary planning policy polynomial polynomials
poverty power prediction predictions pretrained price prices primes privacy problems processors proof proofs properties
protocol protocols quantile quantum radiation random real recognition records recurrent redshift reinforcement relativistic
relativity reports representation representations requirements review rings risk risks rocks safety scale scattering
scheduling school search searching security selection semantic sentence sequential sets sheaves sky solar solutions spaces
spectra spectral spectroscopy speech star stars state states statistical stellar stochastic strong structural structured
students studies study sums supersymmetry supervised support supporting survey symmetries symmetry systems tax taxes
teachers teaching theorems theories theory thermal tolerance tools topological toward towards tracking trade trained
treatment tree trees trends trust turbulence turbulent unemployment universe unsupervised values varieties vision wage wages
water wave waves weak welfare women word words world`.split(/\s+/));
const ENDING = /^[a-z]{3,}(?:ings?|ness|ful|ship|ously|ally|ically|ity|ies|ous|ical|ogy|ed)$/;
/** What stands in names of persons, and joins them. */
const PARTICLE = /^(?:d[aeiou]s?|del|della|dello|dei|degli|di|la|las|le|les|los|du|van|von|der|den|ter|ten|zu|zur|af|av|bin|ibn|al|el|y|e|et|und|and|en|i|jr|sr|st)$/i;
/** Endings of the others, in a word that is no name: "Deep learning aplicado", "Machine learning basierte Regelung". */
const OTHER_ENDING = /^(?!(?:techniques?|unique|critiques?|oblique|replica|silica|mica|amateurs?|entrepreneurs?)$)\p{L}{2,}(?:[aio]d[oa]s?|zion[ei]|[ií]c[oa]s?|iques?|\p{L}{3}ung(?:en)?|lich(?:e[nrs]?)?|isch(?:e[nrsm]?)?|mente|mento|ismo|eurs?|euses?|elles?)$/u;
const OF_NAMES = /^(?:de|la|le|el|von|van|der|di|da)$/;
const AND = /^(?:et|and|e|y|und)$/;
/** "The Garden Society of London" in the place of an author. */
const BODY = /(?<!\p{L})(?:Society|Association|Institute|Foundation|Organi[sz]ation|Commission|Office|Cent(?:re|er)|Consortium|Council|Department|Committee|Bureau|Agency)(?!\p{L})/u;
/** What begins the name of the book a paper stands in. */
const WITHIN = /^(?:in|em|en|dans|nel|nella|im|aus)$/i;
/** What names of journals, publishers and addresses have, and no title. */
const VENUE = /(?<!\p{L})(?:journal|proceedings|proc|transactions|trans|ieee|acm|annals|ann|acta|lecture notes|lect|springer|elsevier|wiley|press|university|editor|edit|éd|eds?|hrsg|verlag|vol|volume|no|nr|pp?|pages?|seiten|arxiv|corr|doi|https?|url|isbn|issn|phys|math|rev|lett|bull|comm|commun|amer|j|science|nature|annales|revue|revista|rivista|zeitschrift|anais|actes|atti|actas|phd|ph|thesis|thèse|tese|tesis|tesi|dissertation|preprint|available|dispon|accessed|editora|editorial|éditions|editrice)(?!\p{L})/iu;
/** The journal itself, where the entry has no title of three words before it. */
const JOURNAL = /^\s*(?:advances|reports|reviews?|publications|contributions|notices|studies|progress|trends|topics|archives?|memoirs|communications|letters)\s+(?:in|on|of|to)(?!\p{L})/iu;
const QUOTED = /[“„«"‘”][^”“»"„]{12,300}[”“»"]|‘‘[^’]{12,300}’’/gu;
const SIGN = /[,;:()“”"«»„?!–—[\]]/;
const PARTS = /[^,;:()“”"«»„?!–—[\].]+(?:\.(?=\p{L}))?|[\s\S]/gu;
const ADDRESS = /(?:https?:\/\/|www\.)\S+/g;
/** What an entry says beside its title in the paper's language: months, editions, "Descargado de", "Zugriff am". */
const BESIDE = /^(?:avr|janv|janvier|févr|février|mars|avril|mai|juin|juill|juillet|août|sept|septembre|octobre|novembre|déc|décembre|enero|febrero|marzo|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|janeiro|fevereiro|março|maio|junho|julho|setembro|outubro|novembro|dezembro|gennaio|febbraio|aprile|maggio|giugno|luglio|settembre|ottobre|dicembre|januar|februar|märz|juni|juli|oktober|dezember|descargado|recuperado|consultado|accedido|visitado|acceso|acesso|acessado|accesso|consultato|visitato|disponible|disponibile|disponível|consulté|abgerufen|zugegriffen|zugriff|verfügbar|edizione|edición|edição|édition|auflage|rapport|traduction|traducción|tradução|traduzione|übersetzt|herausgegeben)$/;
/** Longer than any entry: a paragraph. */
const LONGEST = 1500;

const wordsIn = (text) => text.match(/\p{L}[\p{L}\p{M}'’-]*/gu) || [];
const isSmall = (word) => /^\p{Ll}/u.test(word);
/** "Ann de Oar": no more than names and what stands in them. */
const isName = (words) => words.every((w) => !isSmall(w) || PARTICLE.test(w));

/** Names of persons and no title, "van der Walt y C": short, or with "and" at the begin of the entry, or beside a letter for a first name or a particle. */
const areNames = (words, isFirst) => isName(words) && (words.length < 5 || (words.some((w) => AND.test(w)) && (isFirst || words.some((w) => /^\p{Lu}$/u.test(w) || (PARTICLE.test(w) && !AND.test(w))))));

/** Where the title of an entry may stand: a list of [from, to], the longest first. In quotes, or the first words that are no name, up to a full stop or the journal. */
function placeOfTitle(said) {
  for (const m of said.matchAll(QUOTED)) if (wordsIn(m[0]).length > 2) return [[m.index, m.index + m[0].length]];
  const parts = [...said.matchAll(PARTS)].map((m) => ({ text: m[0], from: m.index, to: m.index + m[0].length, words: wordsIn(m[0]) }));
  const first = parts.findIndex(({ words, text }, n) => words.length > 2 && !areNames(words, !n) && !JOURNAL.test(text) && !(!n && BODY.test(text)) && !VENUE.test(words.slice(0, 2).join(' ')) && (words.length > 4 || words.some((w) => isSmall(w) && !PARTICLE.test(w))));
  if (first < 0) return [];
  let { from, to } = parts[first];
  // "Inflation dynamics: a structural analysis"; but "Ann Oar: Stones of the wall"
  const [before, colon] = parts.slice(Math.max(0, first - 2), first);
  if (colon?.text === ':' && before.words.some((w) => isSmall(w) && !PARTICLE.test(w)) && !VENUE.test(before.text)) from = before.from;
  for (let n = first + 1; n + 1 < parts.length && /^[,:–—?!;]$/.test(parts[n].text); n += 2) {
    const { text, words } = parts[n + 1];
    const isComma = parts[n].text === ',';
    if (!words.length || (isComma && (WITHIN.test(words[0]) || isName(words))) || VENUE.test(text) || /\d{3}/.test(text)) break;
    to = parts[n + 1].to;
  }
  // what follows a comma may be the journal all the same: "…, Boletín de los Jardines 12"; a number at the end is that of its volume
  return [[from, to], ...(to > parts[first].to ? [[from, parts[first].to]] : [])];
}

/** Small words the other languages have and English has not, and letters with marks in a word that is no name. */
const isForeign = (words) => words.some((w, i) => {
  const word = w.toLowerCase();
  if (isSmall(w) && (/[^\x00-\x7f’-]/.test(w) || OTHER_ENDING.test(w))) return true;
  if (OF_NAMES.test(word)) return !!words[i + 1] && isSmall(words[i + 1]);
  return others.some(([, list]) => list.has(word)) && !listOf('en').has(word);
});

/** Whether the words of a title are English beyond doubt: two of them no other language has, and none is of another. */
function isEnglish(words) {
  const english = listOf('en');
  // "of" is Dutch as well
  const evidence = words.map((w) => w.toLowerCase()).filter((w, i) => w === 'of' || (english.has(w) && !others.some(([, list]) => list.has(w))) || CONTENT.has(w) || (isSmall(words[i]) && ENDING.test(w)) || w.split('-').some((part) => part.length > 4 && CONTENT.has(part)));
  return new Set(evidence).size > 1 && evidence.length >= words.length / 8 && !isForeign(words);
}

/**
 * { from, to, isAll } of the title in an entry where it is English beyond
 * doubt, by its places in `said`; else null. `isAll`: nothing beside it is of
 * the paper's language `own`, so the entry may be told in English as a whole.
 */
function englishTitle(said, own) {
  if (said.length > LONGEST || !listOf(own) || /^en/i.test(own)) return null;
  const text = said.replace(ADDRESS, (address) => ' '.repeat(address.length));
  const place = placeOfTitle(text).find(([from, to]) => !/\d\s*$/.test(text.slice(from, to)) && isEnglish(wordsIn(text.slice(from, to))));
  if (!place) return null;
  const english = listOf('en');
  const rest = [text.slice(0, place[0]), text.slice(place[1])].map(wordsIn);
  // "y" and "et" between two names are of the paper, and no reason to part the entry
  const isOwn = (list) => list.some((w, i) => { const word = w.toLowerCase(); return BESIDE.test(word) || (isSmall(w) && /[^\x00-\x7f’-]/.test(w)) || (isSmall(w) && listOf(own).has(word) && !english.has(word) && !(PARTICLE.test(word) && list[i + 1] && !isSmall(list[i + 1]))); });
  return { from: place[0], to: place[1], isAll: !rest.some(isOwn) };
}

/** Whether a line that stands by itself, a heading or "Other language version of abstract", is English beyond doubt; one without a small word may be a name or a term. */
function isEnglishLine(said) {
  const words = wordsIn(said);
  const english = listOf('en');
  // "The updated model, extrait de [13]", "University of Manchester, Mánchester, Reino Unido"
  if (words.some((w) => OF_NAMES.test(w) || /[^\x00-\x7f’-]/.test(w))) return false;
  return words.length > 2 && words.length < 30 && isEnglish(words) && words.map((w) => w.toLowerCase()).some((w) => w === 'of' || (english.has(w) && !others.some(([, list]) => list.has(w))));
}

module.exports = { englishTitle, isEnglishLine };
