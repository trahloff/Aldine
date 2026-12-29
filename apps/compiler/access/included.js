/** The words of a picture that is a PDF's page: whole pages put in with \includepdf cannot be tagged, only told. */
const { operators, multiply, TextState, PAINT } = require('./content.js');
const { Stream, Str } = require('./pdf.js');

const MOST_DEPTH = 5;
/** Forms may show each other many times over. */
const MOST_FORMS = 2000;

/** The text of a form in the order it is drawn, lines and words apart, at most about `limit` characters; null when the form is blank. */
function wordsOfForm(pdf, fonts, form, limit) {
  let out = '';
  let end = null;
  let blank = true;
  let forms = 0;
  const add = (text, [x, y], size) => {
    if (end && !/\s$/.test(out)) {
      if (Math.abs(y - end[1]) > 0.5 * size) out = /\p{Ll}-$/u.test(out) && /^\p{Ll}/u.test(text) ? out.slice(0, -1) : `${out} `;
      else if (x - end[0] > 0.15 * size || x < end[0] - size) out += ' ';
    }
    out += text;
  };
  const read = (stream, outer, depth) => {
    if (stream instanceof Stream && stream.dict.get('Subtype')?.name === 'Image') blank = false;
    if (!(stream instanceof Stream) || stream.dict.get('Subtype')?.name !== 'Form' || depth > MOST_DEPTH || ++forms > MOST_FORMS) return;
    const resources = pdf.get(stream.dict.get('Resources')) || new Map();
    const named = pdf.get(resources.get('Font')) || new Map();
    const objects = pdf.get(resources.get('XObject')) || new Map();
    const state = new TextState((n) => (named.has(n) ? fonts.info(named.get(n)) : null));
    state.page = multiply((pdf.get(stream.dict.get('Matrix')) || [1, 0, 0, 1, 0, 0]).map((v) => pdf.get(v)), outer);
    for (const o of operators(pdf.data(stream))) {
      if (out.length > limit) return;
      if (o.op === 'Do') { read(pdf.get(objects.get(o.args[0]?.name)), state.page, depth + 1); continue; }
      if (PAINT.has(o.op) || o.op === 'sh' || o.op === 'BI') blank = false;
      if (!['Tj', 'TJ', "'", '"'].includes(o.op)) { state.apply(o); continue; }
      if (o.op === "'" || o.op === '"') state.apply(o);
      const { font } = state;
      for (const x of o.op === 'TJ' ? o.args[0] : [o.args[o.args.length - 1]]) {
        if (typeof x === 'number') state.move(-x / 1000 * state.size);
        if (!(x instanceof Str) || !font) continue;
        for (let k = 0; k < x.bytes.length; k += font.twoBytes ? 2 : 1) {
          const code = font.twoBytes ? x.bytes[k] * 256 + (x.bytes[k + 1] || 0) : x.bytes[k];
          const m = state.matrix();
          const text = fonts.meaning(font, code);
          if (text) add(text, m.slice(4), state.size * Math.hypot(m[0], m[1]));
          state.move(font.width(code) * state.size + state.spacing);
          end = state.matrix().slice(4);
        }
      }
    }
  };
  read(form, [1, 0, 0, 1, 0, 0], 0);
  const words = out.normalize('NFC').replace(/[\0-\x1f\ufffd]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words && blank) return null;
  return words.length > limit ? `${words.slice(0, limit).replace(/\s\S*$/, '')} …` : words;
}

module.exports = { wordsOfForm };
