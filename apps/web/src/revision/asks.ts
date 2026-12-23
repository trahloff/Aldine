import { markerOf, plain, sentenceSpots } from './text';

/**
 * Which sentences of a review or an editor's letter ask for something. By
 * their words only, so it is a guess: it is used to make points out of text
 * that would otherwise wait for nobody, and to offer places to split. When in
 * doubt a sentence asks.
 */

export const MAIL_HEAD = /^(?:from|to|cc|bcc|subject|date|sent|reply-to|von|an|betreff|datum|gesendet):(?:\s|$)/i;

const VERBS = 'add|adjust|address|analy[sz]e|avoid|change|check|cite|clarify|compare|complete|condense|consider|correct|cut|define|delete|describe|discuss|drop|elaborate|ensure|expand|explain|extend|fix|format|give|improve|include|indicate|insert|justify|label|list|make|mention|move|name|proofread|provide|quantify|reconsider|reduce|refer|remove|rename|reorgani[sz]e|repeat|rephrase|replace|report|rerun|rewrite|rework|say|shorten|show|simplify|specify|spell|split|submit|send|upload|attach|deposit|blind|contact|state|supply|tell|test|tone|translate|update|use|verify';
const LEAD_IN = '(?:(?:and|also|then|but|or|either|so|finally|lastly|next|in addition|additionally|furthermore|moreover|first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth(?:ly)?)[,:]?\\s+|(?:major|minor)[.:]\\s+)*';
const ASKS = [
  /\b(?:please|kindly|bitte|veuillez|merci de|prière de|por favor|per favore)\b|[请請]|してください/i,
  /\b(?:must|should|ought to|needs?|needed|ha(?:s|ve) to|required?|requires|mandatory|necessary|make sure|be sure|sollten?|muss|müssen|fehlt|fehlen|unklar|devrai(?:t|ent)|doi(?:t|vent)|il faut|manquent?|deben?|debería|faltan?|dovrebbe|manca)\b/i,
  /\b(?:i|we|he|she|they|journal|editors?|board|office)(?![a-z])[^.?!]{0,50}\b(?:ask|asks|request|expect|expects|insist|suggest|suggests|recommend|recommends|urge|encourage|want|wants|(?:would|'d|’d) (?:\w+ )?(?:like|prefer|appreciate|welcome|be grateful)|wish to see|advise|propose|miss)\b/i,
  /\b(?:reviewers?|referees?|R\d)\b[^.?!]{0,50}\b(?:asks?|requests?|insists?|recommends?|suggests?)\b/i,
  /\b(?:could|can|would|will) (?:you|the authors?)\b/i,
  /\b(?:missing|lacks?|lacking|absent|unclear|incomplete|inconsistent|incorrect|wrong|illegible|unacceptable|not (?:acceptable|enough|sufficient|clear|stated|explained|given|reported|described|defined|discussed|mentioned|justified|provided|shown|convinced|convincing|follow|supported|told))\b|\bnor (?:do|does|is|are)\b|\bexceeds?\b|\b(?:too|longer|larger|more|shorter) (?:long|short|small|many|few|vague|strong|than (?:the|our)\b[^.]*\b(?:allow|limit|permit))/i,
  /\bi (?:find|found|see|saw) no\b|\bi (?:do not|don't|cannot|could not|fail to) (?:see|find|understand|follow|think)\b/i,
  /\b(?:is|are) (?:\w+ly )?(?:encouraged|recommended|requested|expected|asked|advised|appreciated|invited)\b|\bnicht (?:erklärt|klar|angegeben|belegt|beschrieben)\b/i,
  /\bit would (?:be|help)\b|\bwould (?:help|benefit|be (?:good|useful|helpful|better|desirable))\b/i,
  /\bdo not forget\b|\bi would (?:also )?(?!like to (?:invite|thank))[a-z]+\b|\b(?:could|might) be \w+er\b/i,
  /(?:^|\bund |, )\p{L}+e?n Sie\b|\bzu (?:lang|kurz|klein|groß|viele?|wenige?)\b|\bveraltet\b|\bwäre\b[^.]*\b(?:gut|schön|hilfreich|besser)\b|\bwir (?:benötigen|erwarten|bitten)\b|\berwarten wir\b/iu,
  /^\p{L}+ez\b|\bdépassent?\b|\billisibles?\b|\bil serait\b/iu,
  /[?？]["'”’)\]]*\s*$/,
  new RegExp(`^${LEAD_IN}(?:${VERBS})\\b(?!ing)`, 'i'),
];
/** Sending the revision back, deadlines, how to log in: asked of everyone, answered by doing it. */
const ROUTINE = /\b(?:re-?submit|submit|submission|send|upload|return)\b|\bpoint[- ]by[- ]point\b|\bwithin (?:\d+|\w+) (?:days?|weeks?|months?)\b|\bdeadline\b|\blog(?:ging)? ?in\b|\bclick\b|\bfollowing (?:link|url)\b|https?:|\bcontact\b|\b(?:write|get back|reach out) to (?:me|us)\b|\bif anything is unclear\b|\bhesitate\b|\bfeel free\b|\bplease (?:note|find|see|be aware|let (?:me|us) know|revise\W*$)|\b(?:answer|address|respond to|reply to|consider|take into account)\b[^.]{0,30}\b(?:comments?|reviews?|reviewers?|referees?|reports?|concerns|points)\b|\b(?:revise|revising|revision of) (?:your|the) (?:manuscript|paper|submission|article)\b|\bif you (?:disagree|have (?:any )?questions|need more time|decide|wish|are unable|cannot)\b/i;
/** What a request in a routine sentence is about when it is one of its own. */
const SUBSTANCE = /\b(?:statements?|abstract|figures?|tables?|data|code|ethics|ethical|references?|sections?|title|keywords|words|pages|highlights|licen[cs]e|copyright|permissions?|checklist|supplement\w*|appendix|captions?|orcid|funding|conflicts?|competing|contributions?|methods?|conclusions?|introduction|discussion|language|english|anonymi[sz]e\w*|format|template|cover letter|graphical)\b/i;
/** Neither the decision itself nor what a mail program adds. */
const NO_REQUEST = /\bno need\b|\bwould want to read\b|\b(?:invite|inviting|like to invite|encourage) (?:you to (?:revise|re-?submit|submit)|an?\b[^.]*\brevision)|\b(?:must|need) not (?:concern|worry)\b|\bneeds? no (?:changes?|answer)\b|\b(?:decision|recommend(?:s|ation)?|decided)\b[^.]{0,40}\b(?:is|to|:)\b[^.]{0,20}\b(?:major|minor|accept|reject)\w*|\bwe require (?:major|minor) revisions?\b/i;
/** "I have three requests": they follow. */
const ANNOUNCES = /\b(?:two|three|four|five|six|seven|several|some|few|following|own|\d)\b[^.]{0,30}\b(?:requests?|points?|comments?|remarks?|issues?|concerns?|changes|questions?|items|suggestions?|things|matters)\b/i;
const THANKS = /^(?:thank|thanks|dear\b|i am (?:pleased|happy|writing)|we are (?:pleased|happy)|many thanks|sehr geehrte|vielen dank)/i;

/** What a mail program or the journal's system adds. */
const MAIL = /\b(?:do not|don't|cannot) reply\b|\bunsubscribe\b|\bintended recipient\b|\bbefore printing\b|\bantworten sie (?:bitte )?nicht\b/i;

type Ask = 'yes' | 'routine' | 'no';
function askOf(sentence: string): Ask {
  const s = plain(sentence).replace(/\s+/g, ' ').trim().replace(/^(?:[-–—*•]|\(?\w{1,3}[.)])\s+/, '');
  if (MAIL_HEAD.test(s)) return 'no';
  const text = s.replace(new RegExp(NO_REQUEST.source, 'gi'), ' ');
  if (MAIL.test(text) && !SUBSTANCE.test(text)) return 'no';
  if (!ASKS.some((re) => re.test(text))) return 'no';
  return ROUTINE.test(text) && !SUBSTANCE.test(text) ? 'routine' : 'yes';
}

const ORDINAL = /^(?:and\s+)?(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|last|final|erstens|zweitens|drittens|premièrement|deuxièmement)(?:ly)?\b[,:]?\s/i;
/** "(1) …; (2) …" inside a sentence: where each begins. */
function inlineNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(^|[.;:,?!]\s+(?:and\s+|or\s+)?|\n\s*)\(?(\d{1,2}|[a-h]|i{1,3}|iv|v)\)\s+(?=\S)/gi)) {
    const n = /^\d/.test(m[2]) ? Number(m[2]) : /^(?:i{2,3}|iv|v)$/i.test(m[2]) || (out.length === 0 && /^i$/i.test(m[2])) ? ['i', 'ii', 'iii', 'iv', 'v'].indexOf(m[2].toLowerCase()) + 1 : m[2].toLowerCase().charCodeAt(0) - 96;
    if (n === out.length + 1) out.push(m.index + m[1].length);
  }
  return out.length > 1 ? out : [];
}
/** Goes on about the request before it: "Please add it there." */
const CARRIES_ON = (s: string) => {
  if (/^\W*(?:nor|further\w*|moreover|in addition|additionally|besides|\w+ (?:\w+ )?also|also)\b/i.test(plain(s))) return false;
  const words = plain(s).trim().split(/\s+/);
  const back = /^\W*(?:it|its|them|they|this|these|that|those|both|so)\W*$/i;
  return words.slice(0, 4).some((w) => back.test(w)) || (words.length <= 9 && words.some((w) => back.test(w))) || (words.length <= 3 && /^please\b/i.test(words[0] ?? ''));
};

/** A piece of `text` from `from` to the next one's; `asks` when it is a request with what leads to it. */
export interface Request { from: number; asks: boolean }

/** `text`, one paragraph or point, as its requests. `alone`: what comes before the first one, but for
 *  the sentence right before it, and an announcement of requests are pieces of their own. */
export function requests(text: string, width = 0, alone = false, col = 0): Request[] {
  const numbers = inlineNumbers(text);
  const bullets = [...text.matchAll(/^/gm)].map((m) => m.index).filter((i) => markerOf(text.slice(i).split('\n', 1)[0]));
  const listed = new Set([...numbers, ...(bullets.length > 1 ? bullets : [])]);
  const at = [...new Set([0, ...sentenceSpots(text, width, col), ...listed])].filter((i) => i === 0 || text.slice(0, i).trim()).sort((a, b) => a - b);
  const sentences = at.map((from, i) => ({ from, text: text.slice(from, at[i + 1]) })).filter((s) => s.text.trim());
  const ordered = sentences.filter((s) => ORDINAL.test(s.text.trim())).length > 1;
  const kinds = sentences.map((s) => askOf(s.text));
  // A list is one of requests when its introduction or any item asks.
  const list = [...listed].length > 0 && kinds.includes('yes');
  const out: Request[] = [];
  /** Where the piece in hand begins, and whether its request has come. */
  let from = 0;
  let done = false;
  let inList = false;
  const next = (start: number) => { if (start > from) { out.push({ from, asks: done }); from = start; } done = false; };
  let context = 0;
  sentences.forEach((s, i) => {
    const forced = (list && listed.has(s.from)) || (ordered && ORDINAL.test(s.text.trim()));
    if (forced) {
      if (alone || done || inList) next(s.from);
      done = true;
      inList = true;
    } else if (inList && listed.size > 0 && !ordered) {
      return; // an item's own sentences
    } else if (kinds[i] === 'yes') {
      const announced = ANNOUNCES.test(s.text) && (/[:]\s*$/.test(s.text) || !/\bplease\b/i.test(s.text)) && i + 1 < sentences.length && kinds.slice(i + 1).includes('yes');
      if (announced && !done) { context = i + 1; return; }
      if (done && !(i === context && CARRIES_ON(s.text))) next(sentences[Math.max(context, 0)].from);
      if (alone && !out.some((r) => r.asks) && !done) {
        const lead = i > context && !THANKS.test(sentences[i - 1].text.trim()) && !ANNOUNCES.test(sentences[i - 1].text) && kinds[i - 1] === 'no' ? i - 1 : i;
        next(sentences[lead].from);
      }
      done = true;
      context = i + 1;
    }
  });
  out.push({ from, asks: done });
  return out;
}

/** Whether anything in `text` asks, what is asked of every author included. */
export const asksAtAll = (text: string, width = 0, col = 0): boolean => {
  const at = [0, ...sentenceSpots(text, width, col)];
  return at.some((from, i) => { const s = text.slice(from, at[i + 1]); return !(ANNOUNCES.test(s) && /:\s*$/.test(s)) && askOf(s) !== 'no'; });
};
/** Where a point that asks for several things could be split: before each request but the first. */
export const requestSpots = (text: string, width = 0, col = 0): number[] => {
  const found = requests(text, width, false, col).filter((r) => r.asks);
  return found.length > 1 ? found.slice(1).map((r) => r.from) : [];
};
