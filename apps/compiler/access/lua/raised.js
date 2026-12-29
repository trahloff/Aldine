/**
 * Small raised and lowered letters that a font of OpenType has as signs of
 * their own: 2nd with VerticalPosition, 1/2 with Fractions and the
 * marks of notes with realscripts. The PDF then says ²ⁿᵈ, ¹⁄₂ and ¹, of which
 * many screen readers leave the letters out. Back to what the author typed;
 * m² and H₂O stay, as they say more than m2.
 */
const { isText } = require('../elements.js');
const { withoutComment } = require('../source.js');

const RAISED = /^[²³¹⁰ⁱ⁴-₎ₐ-ₜᵃ-ᵡᶜ-ᶿʰ-ʸˡˢ⁄]+$/u;
const plain = (text) => text.normalize('NFKC').replaceAll('⁄', '/').replaceAll('−', '-');

/** Tells the raised letters in `pieces` as plain ones; `tree`: what was open when. */
function readRaised(record, source, tree, pieces) {
  const text = pieces.filter((p) => isText(p) && p.text);
  // XeTeX's PDF has the plain letters, but LuaTeX's notes of the paper have the raised ones
  const isOfFont = (p) => {
    const noted = p?.code > 0x7f && p.code <= 0x10ffff && (record.meanings.get(`${p.font} ${p.code}`) || String.fromCodePoint(p.code));
    return !!noted && RAISED.test(noted) && !RAISED.test(p.text) && plain(noted) === p.text;
  };
  if (!text.some((p) => RAISED.test(p.text) || isOfFont(p))) return;
  // who types ⁿ means it
  const typed = new Set(record.files.flatMap((_, file) => (file ? source.lines(file) : [])).map(withoutComment).join('').match(/[^\0-\x7f]/gu));
  const isRaised = (p) => isOfFont(p) || (!!p && RAISED.test(p.text) && ![...p.text].some((c) => typed.has(c)));
  const isInNote = (p) => { for (let n = tree.at[p.moment]; n; n = n.up) if (n.kind === 'I') return n; return null; };
  for (let i = 0, end; i < text.length; i = end) {
    end = i + 1;
    if (!isRaised(text[i])) continue;
    const isBeside = (p) => isRaised(p) && !p.space && p.stream === text[i].stream && p.moment === text[i].moment;
    while (isBeside(text[end])) end++;
    const group = text.slice(i, end);
    const said = group.map((p) => p.text).join('');
    const note = isInNote(text[i]);
    const isMark = note ? !i || isInNote(text[i - 1]) !== note : record.events[text[i].moment + 1]?.code === 'I' && text[end]?.moment !== text[i].moment;
    if (!isMark && !/\p{L}/u.test(said) && !/.⁄./u.test(said)) continue;
    if (RAISED.test(said)) {
      const reads = { text: plain(said) };
      for (const p of group) Object.assign(p, { text: plain(p.text), reads });
    }
    // the mark of a note is found by its size and place
    if (isMark) for (const p of group) { p.y += 0.35 * p.size; p.size *= 0.6; }
  }
}

module.exports = { readRaised };
