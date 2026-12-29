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

/** How many of `words` are small words of each language, the most first: [{ tag, share, kinds }]. */
function sharesOf(words) {
  return LISTS.map(([tag, list]) => { const hits = words.filter((w) => list.has(w)); return { tag, share: hits.length / words.length, kinds: new Set(hits).size }; })
    .sort((a, b) => b.share - a.share);
}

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
const TOO = { de: ['in'], nl: ['in', 'we'], it: ['in', 'la'], fr: ['de', 'la', 'se'], es: ['de', 'la', 'no'], pt: ['de', 'se', 'que'], ca: ['de', 'la', 'que', 'per', 'una', 'del'], ro: ['de', 'la', 'se', 'un'], sv: ['en', 'de'], da: ['en', 'de', 'for'], nb: ['en', 'de', 'for'] };
/** Languages so near each other that a paragraph of one may be taken for the other. */
const NEAR = [['da', 'nb', 'nn', 'no'], ['cs', 'sk'], ['es', 'gl'], ['pt', 'gl'], ['nl', 'af']];
const areNear = (a, b) => a === b || NEAR.some((group) => group.includes(a) && group.includes(b));
/** The entry of a list of references has a year. */
const YEAR = /(?<!\d)(?:1[6-9]|20)\d\d(?!\d)/;

/**
 * The language of a paragraph when its words leave no doubt that it is another
 * than the document's (`own`, a tag); else null. `of`: 'list' where it stands
 * in one, as the titles of works do, which have few small words, or 'heading'.
 */
function otherLanguage(text, own, of = '') {
  const said = text.normalize('NFC');
  const words = said.toLowerCase().match(/\p{L}+/gu) || [];
  const isTitle = of === 'heading' || (of === 'list' && YEAR.test(said));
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
  const [first, second] = sharesOf(words);
  const standsOut = first.share > 0.1 && first.share > 1.25 * second.share && first.kinds >= 5;
  return standsOut ? { tag: variantOf(first.tag, text), name: NAMES[first.tag] } : { tag: null };
}

/** Whether a text, also a short one, is English by its small words. */
function isEnglish(text) {
  const [first, second] = sharesOf(text.toLowerCase().match(/\p{L}+/gu) || []);
  return first.tag === 'en-US' && first.share > 0.1 && first.share > 1.25 * second.share;
}

module.exports = { languageByLetters, languageOf, tagOf, languageByWords, otherLanguage, isEnglish };
