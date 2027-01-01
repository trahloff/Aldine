/** Languages as babel and polyglossia call them, as BCP 47 tags. */
const TAGS = {
  english: 'en-US', american: 'en-US', usenglish: 'en-US', british: 'en-GB', ukenglish: 'en-GB', australian: 'en-AU', canadian: 'en-CA', newzealand: 'en-NZ',
  german: 'de-DE', ngerman: 'de-DE', germanb: 'de-DE', austrian: 'de-AT', naustrian: 'de-AT', swissgerman: 'de-CH', nswissgerman: 'de-CH',
  french: 'fr-FR', francais: 'fr-FR', frenchb: 'fr-FR', acadian: 'fr-CA', canadien: 'fr-CA', spanish: 'es-ES', catalan: 'ca-ES', galician: 'gl-ES', basque: 'eu-ES', italian: 'it-IT',
  portuguese: 'pt-PT', portuges: 'pt-PT', brazilian: 'pt-BR', brazil: 'pt-BR', romanian: 'ro-RO', latin: 'la', greek: 'el-GR', polutonikogreek: 'el-GR',
  dutch: 'nl-NL', afrikaans: 'af-ZA', danish: 'da-DK', norwegian: 'nb-NO', norsk: 'nb-NO', nynorsk: 'nn-NO', swedish: 'sv-SE', icelandic: 'is-IS', finnish: 'fi-FI', estonian: 'et-EE',
  polish: 'pl-PL', czech: 'cs-CZ', slovak: 'sk-SK', slovene: 'sl-SI', slovenian: 'sl-SI', croatian: 'hr-HR', serbian: 'sr-RS', serbianc: 'sr-RS', bosnian: 'bs-BA', macedonian: 'mk-MK', bulgarian: 'bg-BG',
  russian: 'ru-RU', ukrainian: 'uk-UA', belarusian: 'be-BY', lithuanian: 'lt-LT', latvian: 'lv-LV', hungarian: 'hu-HU', magyar: 'hu-HU', albanian: 'sq-AL', turkish: 'tr-TR', azerbaijani: 'az-AZ',
  irish: 'ga-IE', welsh: 'cy-GB', scottish: 'gd-GB', breton: 'br-FR', esperanto: 'eo', indonesian: 'id-ID', malay: 'ms-MY', vietnamese: 'vi-VN', thai: 'th-TH',
  arabic: 'ar', persian: 'fa-IR', farsi: 'fa-IR', hebrew: 'he-IL', urdu: 'ur-PK', hindi: 'hi-IN', bengali: 'bn-BD', tamil: 'ta-IN', japanese: 'ja-JP', korean: 'ko-KR', chinese: 'zh-CN', armenian: 'hy-AM', georgian: 'ka-GE',
};

/** The tag of a language by its name, or null. */
const tagOf = (named) => (Object.hasOwn(TAGS, named.toLowerCase()) ? TAGS[named.toLowerCase()] : null);

/**
 * { tag, from }: `named`: the last language babel or polyglossia chose; `tag`:
 * what the PDF says already, by hyperref's pdflang. `from` is `document`, or
 * `default` when neither tells (languageByWords may then).
 */
function languageOf(named, tag = '') {
  if (/^[a-z]{2,3}(-[a-z\d]{2,8})*$/i.test(tag)) return { tag, from: 'document' };
  const known = tagOf(named);
  return known ? { tag: known, from: 'document' } : { tag: 'en-US', from: 'default' };
}

/** Small words every text of a language is full of, chosen to tell it from its neighbours: about a third of all its words. */
const SMALL_WORDS = {
  'en-US': 'the of and is in to that for with this are we be by as',
  'de-DE': 'der die und das ist nicht mit eine den von zu wird sich auf im dem',
  'fr-FR': 'le les des est une dans que pour pas sur qui du et au cette ce',
  'es-ES': 'el los las una que del por con para es en se y como lo',
  'it-IT': 'il di che della per una sono con del è gli nel si le dei',
  'pt-PT': 'o os que não uma do da em para com as dos é no na',
  'nl-NL': 'de het een van en is dat niet met voor op te zijn die aan',
  // no letter alone, which may be an initial, and nothing that Spanish, French or Italian is full of
  'pl-PL': 'na do nie się jest że dla jak przez od oraz są tym który lub być',
  'cs-CZ': 'se na je že pro jako jsou nebo ve ale tak který při podle není',
  'sk-SK': 'sa na je že pre ako sú alebo vo ale tak ktorý pri podľa nie',
  'ca-ES': 'els amb és aquest aquesta dels són també als pel però seva',
  'ro-RO': 'și în cu pe care din sunt nu pentru mai această sau prin fi',
  'tr-TR': 've bir bu için ile olarak olan daha gibi her ise kadar çok',
  'sv-SE': 'och att det som är av för på med den inte till ett har',
  'da-DK': 'og at det som er af på med den ikke til et har kan',
  'nb-NO': 'og at det som er av på med den ikke til et har kan',
};
const LISTS = Object.entries(SMALL_WORDS).map(([tag, words]) => [tag, new Set(words.split(' '))]);
const NAMES = { 'de-DE': 'German', 'fr-FR': 'French', 'es-ES': 'Spanish', 'it-IT': 'Italian', 'pt-PT': 'Portuguese', 'nl-NL': 'Dutch', 'pl-PL': 'Polish', 'cs-CZ': 'Czech', 'sk-SK': 'Slovak', 'ca-ES': 'Catalan', 'ro-RO': 'Romanian', 'tr-TR': 'Turkish', 'sv-SE': 'Swedish', 'da-DK': 'Danish', 'nb-NO': 'Norwegian', 'zh-CN': 'Chinese', 'ja-JP': 'Japanese', 'ko-KR': 'Korean', 'ru-RU': 'Russian', 'uk-UA': 'Ukrainian', 'el-GR': 'Greek' };

/** The language a text's letters alone tell; null for one in Latin letters and for a short one. Formulas and names bring Greek and Latin letters into any text. */
function languageByLetters(text) {
  const count = (is) => (text.match(is) || []).length;
  const all = count(/\p{L}/gu);
  if (all < 100) return null;
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  if (kana + count(/\p{Script=Han}/gu) > 0.3 * all) return kana > 0.05 * all ? 'ja-JP' : 'zh-CN';
  if (count(/\p{Script=Hangul}/gu) > 0.3 * all) return 'ko-KR';
  if (count(/\p{Script=Cyrillic}/gu) > 0.5 * all) return count(/[іїєґ]/giu) > 0.02 * all ? 'uk-UA' : 'ru-RU';
  return count(/\p{Script=Greek}/gu) > 0.5 * all ? 'el-GR' : null;
}

/** Endings only one of the languages has. */
const ENDINGS = { 'pt-PT': /\p{L}(?:ão|ões)$/u };
/** The lists each small word stands in, and those of the languages with such endings, by their numbers. */
const LISTED = new Map();
const WITH_ENDINGS = LISTS.flatMap(([tag], n) => (ENDINGS[tag] ? [n] : []));
/** How many of `words` are small words of each language, the most first: [{ tag, share, kinds }]. */
function sharesOf(words) {
  if (!LISTED.size) LISTS.forEach(([, list], n) => { for (const word of list) LISTED.set(word, [...(LISTED.get(word) || []), n]); });
  const hits = LISTS.map(() => []);
  for (const w of words) {
    const own = LISTED.get(w) || [];
    for (const n of own) hits[n].push(w);
    for (const n of WITH_ENDINGS) if (!own.includes(n) && ENDINGS[LISTS[n][0]].test(w)) hits[n].push(w);
  }
  return LISTS.map(([tag], n) => ({ tag, share: hits[n].length / words.length, kinds: new Set(hits[n]).size })).sort((a, b) => b.share - a.share);
}

/** The same for the words of a text: that of a whole paper is asked for more than once. */
let last = { text: null, shares: null };
function sharesIn(text) {
  if (last.text !== text) last = { text, shares: sharesOf(text.toLowerCase().match(/\p{L}+/gu) || []) };
  return last.shares;
}

/** The one language that has a small word, by word; null for one that several have. */
const ONLY = new Map();
const onlyIn = (w) => {
  if (!ONLY.size) for (const [tag, list] of ALL_WORDS) for (const word of list) ONLY.set(word, ONLY.has(word) ? null : tag);
  return ONLY.get(w);
};

/** Portuguese as it is written in Brazil or in Portugal, by the words that differ; "pt" where they do not tell. */
const BRAZIL = /(?<!\p{L})(?:você|vocês|equipes?|usuári[oa]s?|registros?|gerenciamentos?|planejamentos?|trens?|ônibus|celular(?:es)?|contatos?|fatos?|\p{L}*[êô][mn][aeiou]\p{L}*|(?:está|estão|estava|estavam|estamos)\s+\p{L}+ndo)(?!\p{L})/giu;
const PORTUGAL = /(?<!\p{L})(?:equipas?|utilizador(?:es)?|registos?|planeamentos?|comboios?|autocarros?|telemóve(?:l|is)|ficheiros?|ecrãs?|contactos?|factos?|\p{L}*[éó][mn][aeiou]\p{L}*|(?:está|estão|estava|estavam|estamos)\s+a\s+\p{L}+[aei]r)(?!\p{L})/giu;
function variantOf(tag, text) {
  if (tag !== 'pt-PT') return tag;
  const [brazil, portugal] = [BRAZIL, PORTUGAL].map((words) => (text.normalize('NFC').match(words) || []).length);
  return brazil > 2 && brazil > 2 * portugal ? 'pt-BR' : portugal > 2 && portugal > 2 * brazil ? 'pt-PT' : 'pt';
}

/** The words an abstract begins with that one language has. */
const ABSTRACT = { en: /^(abstract|summary)(?!\p{L})/iu, de: /^(zusammenfassung|kurzfassung)(?!\p{L})/iu, fr: /^résumé(?!\p{L})/iu, es: /^resumen(?!\p{L})/iu, pt: /^resumo(?!\p{L})/iu, nl: /^samenvatting(?!\p{L})/iu, pl: /^streszczenie(?!\p{L})/iu };

/** Small letters with marks that the words of a language have; others are of names, or of another language. */
const MARKED = { en: '', de: 'äöüß', fr: 'àâçéèêëîïôùûüœæ', es: 'áéíóúüñ', it: 'àèéìíòóùú', pt: 'áâãàçéêíóôõúü', nl: 'éëïóèüö', pl: 'ąćęłńóśźż', cs: 'áčďéěíňóřšťúůýž', sk: 'áäčďéíĺľňóôŕšťúýž', tr: 'çğıiöşüâî', ca: 'àçéèíïóòúü', ro: 'ăâîșțşţ', sv: 'åäöé', da: 'æøåé', nb: 'æøåéòô' };
/** Whether more than one word in thirty of a text, names aside, has a letter that `tag` has not, or more than one letter in thirty is not Latin. */
function hasOthersLetters(text, tag) {
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length > letters.length / 30) return true;
  const words = text.match(/(?<!\p{L})\p{Ll}\p{L}*/gu) || [];
  const isOther = new RegExp(String.raw`(?![a-z${MARKED[tag.slice(0, 2)]}])\p{L}`, 'iu');
  return words.filter((w) => isOther.test(w)).length > words.length / 30;
}
/** Words of a language that stand in the list of another alone. */
const TOO = { de: ['in'], nl: ['in', 'we'], it: ['in', 'la'], fr: ['de', 'la', 'se'], es: ['de', 'la', 'no'], pt: ['de', 'se', 'que', 'as'], ca: ['de', 'la', 'que', 'per', 'una', 'del'], ro: ['de', 'la', 'se', 'un'], sv: ['en', 'de'], da: ['en', 'de', 'for'], nb: ['en', 'de', 'for'] };
/** Languages so near each other that a paragraph of one may be taken for the other. */
const NEAR = [['da', 'nb', 'nn', 'no'], ['cs', 'sk'], ['es', 'gl'], ['pt', 'gl'], ['nl', 'af']];
const areNear = (a, b) => a === b || NEAR.some((group) => group.includes(a) && group.includes(b));
/** The entry of a list of references has a year. */
const YEAR = /(?<!\d)(?:1[6-9]|20)\d\d(?!\d)/;

/** Where a page was found and when, as the author writes it behind the title: the entry is not wholly in the title's language. */
const FETCHED = {
  de: /(?<!\p{L})(?:(?:abgerufen|zugegriffen|aufgerufen|besucht|eingesehen) (?:am|von)|zuletzt (?:abgerufen|besucht|geprüft)|letzter (?:zugriff|abruf)|zugriff am|verfügbar unter)(?!\p{L})/iu,
  fr: /(?<!\p{L})(?:(?:consultée?|visitée?|accédé) le|page consultée|récupérée? (?:de|sur)|disponible (?:sur|à)|dernier accès|téléchargée? (?:de|sur))(?!\p{L})/iu,
  es: /(?<!\p{L})(?:descargado (?:de|el)|recuperado (?:de|el)|(?:consultado|visitado|accedido) (?:el|en)|disponible en|último acceso|última consulta|fecha de (?:acceso|consulta))(?!\p{L})/iu,
  pt: /(?<!\p{L})(?:(?:acesso|acess?ado|acedido) em|disponível em|recuperado de|último acesso|consultado em)(?!\p{L})/iu,
  it: /(?<!\p{L})(?:accessibile (?:all|a)|(?:consultato|visitato) (?:il|per)|disponibile (?:su|all|a)|ultimo accesso|ultima consultazione|recuperato da)(?!\p{L})/iu,
};
/** The words of a web address are no language's: teca.it/book/… */
const withoutAddresses = (text) => text.replace(/(?:https?:\/\/|www\.)\S+/g, ' ');

/**
 * The language of a paragraph when its words leave no doubt that it is another
 * than the document's (`own`, a tag); else null. `of`: 'list' where it stands
 * in one, as the titles of works do, which have few small words, or 'heading'.
 */
function otherLanguage(text, own, of = '') {
  const said = withoutAddresses(text.normalize('NFC'));
  if (of && FETCHED[own.split('-')[0].toLowerCase()]?.test(said)) return null;
  const isTitle = of === 'heading' || (of === 'list' && YEAR.test(said));
  const words = (of === 'list' ? said.replace(BETWEEN_NAMES, (word) => (word === 'and' ? word : ' ')) : said).toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length < (isTitle ? 10 : 15)) return null;
  const [first, second] = sharesOf(words);
  if (areNear(first.tag.split('-')[0], own.split('-')[0].toLowerCase()) || first.kinds < 3 || hasOthersLetters(said, first.tag)) return null;
  const answer = () => variantOf(first.tag, said);
  // a short abstract that says so itself
  if (first.kinds > 4 && words.length < 25 && first.share > 0.25 && first.share > 4 * second.share && (words.length > 19 || ABSTRACT[first.tag.split('-')[0]]?.test(said))) return answer();
  if (first.kinds > 4 && words.length > 24 && first.share > 0.25 && first.share > 2 * second.share) return answer();
  // what is full of long words, but has next to none of the document's own that are not of this language too, as "is" is Dutch and English
  const known = LISTS.find(([tag]) => tag === first.tag)[1];
  const shared = TOO[first.tag.slice(0, 2)] || [];
  const shareOf = (list) => words.filter((w) => list.has(w) && !known.has(w) && !shared.includes(w)).length / words.length;
  const others = LISTS.filter(([tag]) => tag !== first.tag);
  if (first.share <= 0.1 || first.share <= 3 * Math.max(...others.map(([, list]) => shareOf(list)))) return null;
  const ownList = others.find(([tag]) => tag.split('-')[0] === own.split('-')[0])?.[1];
  const ownShare = ownList ? shareOf(ownList) : 0;
  if (words.length > 40 && first.kinds > 4) return ownShare < 0.03 || (words.length > 80 && first.kinds > 6 && ownShare < 0.05 && first.share > 5 * ownShare) ? answer() : null;
  // none of the document's own at all
  const isKnown = !!ownList || isInOtherLetters(own);
  return !ownShare && isKnown && (isTitle || (words.length > 19 && first.kinds > 3 && first.share > 0.14)) ? answer() : null;
}
/** More small words, for a title or a sentence that has few. */
const MORE_WORDS = {
  'en-US': 'a an on from at it its i my our their his was were has have had not but these those some all any between two three new using toward towards via into over under about without within which who what how when where why or can did does more most through during against both if than then else until while each',
  'de-DE': 'ein eines einer einem wie aus bei nach über unter zwischen oder durch gegen am zum zur als auch hat werden wurde sind für vom ihre seine neue zwei',
  'fr-FR': 'de la à aux sous sans entre par avec son sa ses leur leurs ou où comme deux vers contre il ils elle nous sont ont été être plus même ces on or',
  'es-ES': 'de la a al e o sobre entre su sus desde hasta sin más esta este estos son fue han ser también dos unos unas muy ya y',
  'it-IT': 'la a da in al alla alle ai e i lo un su sul sulla dalla nella tra fra come più questo questa anche ha hanno due delle degli dello',
  'pt-PT': 'de a as e o se por mais sobre entre seu sua seus suas ao aos à às pelo pela num numa este esta são foi ser também dois duas sem até',
  'nl-NL': 'in we of als bij door naar over uit tot om ook maar tussen zonder onder wordt werd hun haar deze dit er nog twee was had',
  'pl-PL': 'w i z o po za przed między pod ich jego a u',
  'cs-CZ': 'v k o od po za mezi pod jeho a i u s z do na',
};
/** Words of a line that thanks somebody or tells of a paper, where names fill the rest. */
const THANKS = new Set('thank thanks thankful grateful gratefully acknowledge acknowledges acknowledged acknowledgements supported funded funding grant grants work paper written appeared published cited translation book author authors'.split(' '));
const ALL_WORDS = LISTS.map(([tag, list]) => [tag, new Set([...list, ...(MORE_WORDS[tag] || '').split(' ')])]);
/** Names of more than one word, with what joins them, and what is quoted: "the Conselho de Ann e Ben" */
const NAMED = /(?:(?<=[\p{L}\p{N},;)\]”"»]\s)|(?<=[.:?!]\s))\p{Lu}(?:\.|[\p{L}\p{M}’'-]*)(?:,?\s+(?:(?:d[aeio]s?|du|des|degli|dei|del|dell[ae]|la|le|les|e|et|y|und|and|von|van|der|den|zu|zur|para|pour|per|of|the|for|al?|ao?s?|in|en|em)\s+){0,2}\p{Lu}(?:\.|[\p{L}\p{M}’'-]*))+|[“„«"][^”“»"]{3,200}[”“»"]/gu;
const INITIAL = /(?<!\p{L})\p{Lu}\./gu;
/** Joachim von der Heide, Ann van den Berg: two small words in a row before a capital are of a name. */
const OF_NAMES = /(?<!\p{L})v[oa]n\s+(?:de[nr]?|zu[rm]?)(?=\s+\p{Lu})/giu;
/** "Ann Oar y Ben Reed": the word between two names is of the paper, not of the title. */
const BETWEEN_NAMES = /(?<=\p{Lu}[\p{L}.’'-]*[,.]?\s+)(?:y|e|et|und|and|en|i|a|och|og)(?=\s+\p{Lu})/gu;

/** What Latin shares with the small words of the others, and what is of Latin alone. */
const LATIN_TOO = new Set('a ab ad an at de e est et ex hic i ii iii in is me nec non per post pro se si sub te tu ut v vi via'.split(' '));
const LATIN_ONLY = new Set('ac agitur atque auctore autem cuius cujus cum eius ejus enim hoc nunc qua quae quam quibus quo quod regiis sed seu sive sunt typis ubi usui usum vel'.split(' '));
/** Endings of its cases, by kind: physicae, terrarum, rebus, regiis, experimentis, physicam, spatium. */
const LATIN_ENDINGS = [/.{3}ae$/, /.{2}[ao]rum$/, /.{3}[ei]bus$/, /iis$/, /.{4}(?:[ntd]t|[nr]d|c)is$/, /.{3}[ae]m$/, /.{4}um$/];
/**
 * Whether eight words and more are Latin beyond doubt: a quarter of them have
 * its endings, of two kinds, or are of Latin alone, and none is a small word of
 * another language. Names of species have one kind of ending.
 */
function isLatin(text) {
  const words = text.normalize('NFC').replace(INITIAL, ' ').toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length < 8 || /[^a-zæœ]/.test(words.join('')) || words.some((w) => !LATIN_TOO.has(w) && ALL_WORDS.some(([, list]) => list.has(w)))) return false;
  const kindOf = (w) => (LATIN_ONLY.has(w) ? 'word' : LATIN_ENDINGS.findIndex((ending) => ending.test(w)));
  const hits = new Set(words.filter((w) => kindOf(w) !== -1));
  return hits.size > 2 && words.filter((w) => hits.has(w)).length >= words.length / 4 && new Set([...hits].map(kindOf)).size > 1;
}

/**
 * The language of a title or of a sentence of few words, else null: its small
 * words that no other language has tell it, and none is of `own`. `needed`:
 * how many kinds of them.
 */
function languageOfFew(text, own, needed = 3) {
  if (own.split('-')[0] !== 'la' && !/^key ?words/i.test(text) && isLatin(text)) return 'la';
  const said = withoutAddresses(text.normalize('NFC'));
  if (FETCHED[own.split('-')[0].toLowerCase()]?.test(said)) return null;
  const all = ofFew(said, own, needed);
  if (all || needed < 3) return all;
  const unnamed = said.replace(NAMED, ' ');
  // "This paper appeared in Annales. Théorie des nombres.": the first sentence, where what follows has next to nothing of the document's own
  const first = /^.{20,}?\p{Ll}?[.](?=\s)/su.exec(unnamed)?.[0];
  return titleOf(said, own) || titleOf(unnamed, own) || ofFew(unnamed, own, needed) || (first && kindsOf(unnamed.slice(first.length), own) < 2 ? ofFew(first, own, needed) : null);
}
/** What a longer word of a language looks like: words of its own before small letters, and for German nouns their ends. */
const LOOKS = {
  de: /(?<!\p{L})(?:Über|\p{Ll}*(?:ß|[äöü])\p{Ll}+|\p{L}{3,}(?:ung|ungen|heit|keit|lagen|theorie|rechnung|schaften|körper|lehre)|\p{Ll}{3,}(?:isch|lich)(?:e[nrs]?)?)(?!\p{L})/u,
  fr: /(?<![\p{L}’'])\p{Ll}*(?:[éèêçâîôûœ]\p{Ll}*|\p{Ll}{3}(?:iques?|aux))(?!\p{L})|(?<!\p{L})Théorie(?!\p{L})/u,
  it: /(?<!\p{L})\p{Ll}{3,}(?:zioni?|tà|mente)(?!\p{L})/u,
  es: /(?<!\p{L})\p{Ll}{3,}(?:ción|ciones|dad|dades)(?!\p{L})/u,
  pt: /(?<!\p{L})\p{Ll}{2,}(?:ção|ções|dade|dades)(?!\p{L})/u,
};
const JOURNAL = /^\s*(?:Zeitschrift|Annalen|Mitteilungen|Sitzungsberichte|Abhandlungen|Nachrichten|Archiv|Jahresbericht|Grundlehren|Ergebnisse|Annales|Comptes|Bulletin|Journal|M[ée]moires?|Publications|Rendiconti|Annali|Atti|Anales|Revista|Revue)(?!\p{L})/u;
/**
 * The language of an entry in a list of references whose title has one small
 * word of it and one longer word that looks like it, "Die Theorie der
 * Klassenkörper": only the title counts, for many journals have a name in
 * French or German. Null for all others.
 */
function languageOfTitle(text, own) {
  const parts = withoutAddresses(text.normalize('NFC')).replace(OF_NAMES, ' ').split(/(?<!(?<!\p{L})\p{Lu}\p{Ll}{0,2})[.,:]\s+(?=[\p{Lu}“"«\d])|(?<=\p{Ll}{2})[.]\s+/u);
  // what stands first are the authors, and what has an initial or is a name or two behind them
  const title = parts.slice(1).find((part) => !/(?<!\p{L})\p{Lu}\./u.test(part) && /\p{L}/u.test(part) && !(part.trim().split(/\s+/).length < 3 && !/(?<!\p{L})\p{Ll}{3}/u.test(part)));
  if (!title || JOURNAL.test(title)) return null;
  const words = title.toLowerCase().match(/\p{L}+/gu) || [];
  const ownList = ALL_WORDS.find(([tag]) => tag.split('-')[0] === own.split('-')[0])?.[1];
  const tags = new Set(words.map(onlyIn).filter((tag) => tag && tag.split('-')[0] !== own.split('-')[0]));
  const [tag] = tags;
  if (tags.size !== 1 || !LOOKS[tag.split('-')[0]]?.test(title) || areNear(tag.split('-')[0], own.split('-')[0].toLowerCase())) return null;
  const list = ALL_WORDS.find(([name]) => name === tag)[1];
  const both = TOO[tag.split('-')[0]] || [];
  return words.some((w) => ownList?.has(w) && !list.has(w) && !both.includes(w)) || hasOthersLetters(title, tag) ? null : variantOf(tag, text);
}
/**
 * English for a title of eight words and more that has three of its small
 * words, also those others share, and none of `own`: no title of the other
 * languages goes that far without one. `isShown`: it stands by itself, as a
 * heading and a caption do, and six words with two of them are enough.
 */
function titleOf(said, own, isShown = false) {
  const [en, list] = ['en', own.split('-')[0]].map((l) => ALL_WORDS.find(([tag]) => tag.split('-')[0] === l)?.[1]);
  if (!list || list === en) return null;
  // Geometry and Architecture in capitals is no pair of names there
  const words = said.replace(BETWEEN_NAMES, (word) => (isShown && word === 'and' ? word : ' ')).replace(INITIAL, ' ').toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length < (isShown ? 6 : 8) || words.some((w) => list.has(w) && !en.has(w)) || hasOthersLetters(said, 'en-US')) return null;
  const kinds = (of) => new Set(words.filter((w) => of.has(w))).size;
  const isOnlyIts = (w) => en.has(w) && ALL_WORDS.every(([, other]) => other === en || !other.has(w));
  return kinds(en) > (isShown ? 1 : 2) && words.some(isOnlyIts) && ALL_WORDS.every(([, other]) => other === en || kinds(other) < kinds(en)) ? 'en-US' : null;
}
const kindsOf = (text, tag) => { const list = ALL_WORDS.find(([name]) => name.split('-')[0] === tag.split('-')[0])?.[1]; return new Set((text.toLowerCase().match(/\p{L}+/gu) || []).filter((w) => list?.has(w))).size; };
function ofFew(said, own, needed) {
  const words = said.replace(OF_NAMES, ' ').replace(BETWEEN_NAMES, ' ').replace(INITIAL, ' ').replace(/(?<=[”"’'])s(?!\p{L})/gu, ' ').toLowerCase().match(/\p{L}+/gu) || [];
  const isOwn = ([tag]) => tag.split('-')[0] === own.split('-')[0];
  const ownList = ALL_WORDS.find(isOwn)?.[1];
  if (words.length < 5 || (!ownList && !isInOtherLetters(own))) return null;
  const hits = new Map(ALL_WORDS.map(([tag]) => [tag, []]));
  for (const w of words) {
    const tag = onlyIn(w);
    if (tag) hits.get(tag).push(w);
    if (tag !== 'en-US' && THANKS.has(w)) hits.get('en-US').push(w);
  }
  const found = ALL_WORDS.filter((x) => !isOwn(x)).map(([tag]) => ({ tag, hits: hits.get(tag).length, kinds: new Set(hits.get(tag)).size })).sort((a, b) => b.hits - a.hits);
  const [first, second] = found;
  const list = ALL_WORDS.find(([tag]) => tag === first.tag)[1];
  if (first.kinds < needed || first.hits < words.length / 10 || first.hits <= 3 * second.hits || areNear(first.tag.split('-')[0], own.split('-')[0].toLowerCase())) return null;
  return words.some((w) => ownList?.has(w) && !list.has(w)) || hasOthersLetters(said, first.tag) ? null : variantOf(first.tag, said);
}
/** How many small words of a language a text has that `other` has not. */
function countWordsOf(text, tag, other) {
  const [own, more] = [tag, other].map((t) => ALL_WORDS.find(([name]) => name.split('-')[0] === t.split('-')[0])?.[1]);
  // "in" is German and Italian too
  const both = TOO[other.slice(0, 2).toLowerCase()] || [];
  return own ? (text.normalize('NFC').replace(INITIAL, ' ').toLowerCase().match(/\p{L}+/gu) || []).filter((w) => own.has(w) && !more?.has(w) && !both.includes(w)).length : 0;
}
/** Whether it has any. */
const hasWordsOf = (text, tag, other) => countWordsOf(text, tag, other) > 0;

/** What a language is called in English, by its tag. */
const languageName = (tag) => (/^en\b/i.test(tag) ? 'English' : NAMES[tag] || Object.entries(NAMES).find(([name]) => name.slice(0, 2) === tag.slice(0, 2))?.[1] || `"${tag}"`);

/** Whether the words of a language cannot be taken for those of one in Latin letters. */
const isInOtherLetters = (tag) => /^(?:ru|uk|be|bg|mk|sr|el|zh|ja|ko|ar|fa|ur|he|hi|bn|ta|th|hy|ka)(?!\p{L})/iu.test(tag);

/**
 * The language a text is written in, by its small words: { tag, name }; `tag`
 * is null when it is none of those known here. Null for a text of few words.
 */
function languageByWords(text) {
  const byLetters = languageByLetters(text);
  if (byLetters) return { tag: byLetters, name: NAMES[byLetters] };
  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  if (words.length < 100) return null;
  const [first, second] = sharesIn(text);
  const standsOut = first.share > 0.1 && first.share > 1.25 * second.share && first.kinds >= 5;
  return standsOut ? { tag: variantOf(first.tag, text), name: NAMES[first.tag] } : { tag: null };
}

/** How many times as many small words a text has of one language as of another, both by their tags. */
function outweighs(text, tag, other) {
  const shares = sharesIn(text);
  const [one, two] = [tag, other].map((t) => shares.find((x) => x.tag.split('-')[0] === t.split('-')[0].toLowerCase())?.share || 0);
  return one / Math.max(two, 1e-3);
}

/** Whether a text, also a short one, is English by its small words. */
function isEnglish(text) {
  const [first, second] = sharesIn(text);
  if (first.tag === 'en-US' && first.share > 0.1 && first.share > 1.25 * second.share) return true;
  // a few sentences among names and tables: two words that only English has, and none that only another language has
  const only = new Set((text.toLowerCase().match(/\p{L}+/gu) || []).filter((w) => w.length > 1).map((w) => [w, onlyIn(w)]).filter(([, tag]) => tag).map(([w, tag]) => (tag === 'en-US' ? w : '')));
  return only.size > 1 && !only.has('') && !hasOthersLetters(text, 'en-US');
}

module.exports = { ALL_WORDS, titleOf, hasOthersLetters, areNear, outweighs, countWordsOf, hasWordsOf, hasYear: (text) => YEAR.test(text), languageName, languageOfFew, languageOfTitle, languageByLetters, languageOf, tagOf, languageByWords, otherLanguage, isEnglish };
