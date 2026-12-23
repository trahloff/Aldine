/** Reading pasted text by its lines and sentences, for the splitter and the letter. */

/** Fullwidth digits and brackets read like their ASCII twins, for the patterns only. */
export const plain = (line: string) => line.normalize('NFKC').replace(/、/g, '.').replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
export const isBlank = (line: string) => !line.trim();

export type Style = 'word' | 'r' | 'q' | 'hash' | 'paren' | 'dot' | 'close' | 'sub' | 'letter' | 'bullet';
export interface Marker { style: Style; n: number; label: string; indent: number }

const POINT_WORD = 'comments?|points?|questions?|remarks?|issues?|concerns?|suggestions?|items?|weakness|kommentar|punkt|frage|anmerkung|commentaire|remarque|comentario|pregunta|observaci[oó]n|commento|意见|问题|コメント';
const WORD_MARKER = new RegExp(`^(?:(?:major|minor|general|specific)\\s+)?(?:${POINT_WORD})\\s*(?:#|no\\.?\\s*|nr\\.?\\s*)?(\\d{1,3})(?:\\.(\\d{1,2}))?\\s*(?:\\*{0,2}[.):\\-–—]|\\*{0,2}$)`, 'iu');

/** The number or bullet this line starts with, if any. */
export function markerOf(line: string): Marker | null {
  const p = plain(line);
  const indent = p.length - p.trimStart().length;
  const t = p.trim().replace(/^\*{1,2}(?=\S)/, '');
  const mk = (style: Style, n: string | number, label = String(n)): Marker => ({ style, n: Number(n), label, indent });
  let m = WORD_MARKER.exec(t);
  if (m) return m[2] ? mk('word', m[2], `${m[1]}.${m[2]}`) : mk('word', m[1]);
  m = /^R(?:ev)?\s?\d{1,2}\s?(?:[.\-_:]\s?[CQP]?|[CQP]|#)(\d{1,3})(?:[.):\-–—]|\s|$)/i.exec(t);
  if (m) return mk('r', m[1]);
  m = /^[QCWP]\.?\s?(\d{1,3})\s*[.):]/.exec(t);
  if (m) return mk('q', m[1]);
  m = /^#\s?(\d{1,3})(?:[.):]|\s)/.exec(t);
  if (m) return mk('hash', m[1]);
  m = /^\((\d{1,3})\)/.exec(t);
  if (m) return mk('paren', m[1]);
  m = /^(\d{1,2})\.(\d{1,2})[.):]?\s+\S/.exec(t);
  if (m) return mk('sub', m[2], `${m[1]}.${m[2]}`);
  m = /^(\d{1,3})\s?([.)])(?!\d)/.exec(t);
  if (m) return mk(m[2] === '.' ? 'dot' : 'close', m[1]);
  m = /^\(?([a-z])[.)]\s+\S/.exec(t);
  if (m) return mk('letter', m[1].charCodeAt(0) - 96, m[1]);
  if (/^[-–—*•·▪‣◦●○■]\s+\S/.test(t)) return mk('bullet', 0, '');
  return null;
}

export const normalizeNewlines = (s: string) => s.replace(/\r\n?|[\u2028\u2029\u0085\f\v]/g, '\n');

/** The width e-mail programs wrapped the text at, or 0 when its lines are whole paragraphs. */
export function wrapWidth(text: string): number {
  const lines = text.split('\n');
  const inner = lines.filter((l, i) => l.trim() && lines[i + 1]?.trim()).map((l) => l.trimEnd().length).sort((a, b) => a - b);
  if (!inner.length) return 0;
  const w = inner[Math.min(inner.length - 1, Math.floor(inner.length * 0.95))];
  return w > 110 || w < 40 ? 0 : w;
}

/** Whether the mail program broke the line here: the next word had no room. `col` is where `prev` began on its
 *  own line, for the first line of a block that was cut out of one. A width of 0: every break was meant. */
export function isSoftBreak(prev: string, next: string, width: number, col = 0): boolean {
  if (!width || isBlank(prev) || isBlank(next) || markerOf(next)) return false;
  const full = col + prev.trimEnd().length;
  if (full + 1 + next.trimStart().split(/\s/, 1)[0].length > width) return true;
  // A long line that goes on in the middle of a sentence, whatever the program counted.
  return full >= width * 0.6 && /^\s*\p{Ll}/u.test(next) && /[\p{L}\p{N},]\s*$/u.test(prev);
}

/** "Fig.", "e.g.", an initial, or the number that opens an item: no sentence ends there. */
const ABBREVIATION = /(?:(?:^|[\s(])(?:figs?|eqs?|refs?|secs?|tab|et al|e\.g|i\.e|cf|vs|no|nr|approx|ca|dr|prof|mr|mrs|ms|pp?|vol|resp|\p{L})|(?:^|\n)\s*\d+)\.$/iu;

/** Where a block can be cut: after a sentence, and where a line's end was meant. Offsets in the text.
 *  `marks` are the signs that end a sentence. */
function cuts(text: string, width: number, col: number, marks: string): number[] {
  const out: number[] = [];
  const re = new RegExp(`[${marks}]["'”’»)\\]]*\\s+|[。！？${marks.includes(';') ? '；' : ''}]["”’」』）]*\\s*|\\s*\\n\\s*`, 'gu');
  for (const m of text.matchAll(re)) {
    const at = m.index + m[0].length;
    if (at >= text.length || !text.slice(0, m.index + 1).trim()) continue;
    const ended = m[0].trim() !== '' && !(m[0][0] === '.' && ABBREVIATION.test(text.slice(Math.max(0, m.index - 20), m.index + 1)));
    const breaks = m[0].match(/\n/g)?.length ?? 0;
    if (!ended) {
      if (!breaks) continue;
      const from = text.lastIndexOf('\n', m.index + m[0].indexOf('\n') - 1) + 1;
      const line = text.slice(from, m.index + m[0].indexOf('\n'));
      if (breaks === 1 && isSoftBreak(line, text.slice(at).split('\n', 1)[0], width, from === 0 ? col : 0)) continue;
    }
    out.push(at);
  }
  return out;
}
export const splitSpots = (text: string, width = 0, col = 0): number[] => cuts(text, width, col, '.!?;:');
export const sentenceSpots = (text: string, width = 0, col = 0): number[] => cuts(text, width, col, '.!?');
