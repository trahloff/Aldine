/**
 * Places in a drawing of TikZ that are typed in numbers: (2,1), ++(1cm,0),
 * (30:2), in a scope that is shifted or scaled by typed numbers. Two are one
 * place only when their numbers are the same; what is computed, a macro or a
 * formula, has none.
 */
const { optionsIn } = require('./options.js');

const CM = { '': 1, cm: 1, mm: 0.1, pt: 2.54 / 72.27, bp: 2.54 / 72, in: 2.54 };
const LENGTH = /^\{?\s*([-+]?(?:\d+\.?\d*|\.\d+))\s*(cm|mm|pt|bp|in)?\s*\}?$/;
/** A typed length in centimetres, or null; `unit`: what a bare number has. */
const lengthOf = (text, unit = '') => { const [, n, u] = LENGTH.exec(text.trim()) || []; return n === undefined ? null : Number(n) * CM[u || unit]; };

/** Options with those of the styles they name in their place. */
function expanded(text, styles, depth = 0) {
  return optionsIn(text).flatMap((o) => { const name = o.split('=')[0].trim(); return depth < 5 && styles.has(name) ? expanded(styles.get(name).replace(/#1/g, () => (o.includes('=') ? o.slice(o.indexOf('=') + 1) : '')), styles, depth + 1) : [o]; }).slice(0, 500);
}

/** What the options do to places: scale and shift by numbers; `id` holds what turns or bends them, whose places are only compared with each other. */
function frameOf(text, styles) {
  const f = { id: '', sx: 1, sy: 1, x: 0, y: 0, hasOwnUnits: false, isTurned: false };
  for (const option of expanded(text, styles)) {
    const [, name, value = ''] = /^([a-z ]+?)\s*(?:=\s*([\s\S]*))?$/.exec(option) || [];
    const turn = () => Object.assign(f, { id: `${f.id}|${f.sx},${f.sy},${f.x},${f.y},${option}`, sx: 1, sy: 1, x: 0, y: 0, hasOwnUnits: f.hasOwnUnits || /^[xyz]$/.test(name), isTurned: f.isTurned || !(/shift$/.test(name) || (/^[xyz]$/.test(name) && lengthOf(value) > 0)) });
    if (/^[xy]?scale$/.test(name)) {
      const n = LENGTH.exec(value)?.[2] ? null : lengthOf(value);
      if (n === null) turn(); else { if (name !== 'yscale') f.sx *= n; if (name !== 'xscale') f.sy *= n; }
    } else if (/^[xy]shift$/.test(name)) {
      const n = lengthOf(value, 'pt');
      if (n === null || f.hasOwnUnits) turn(); else if (name === 'xshift') f.x += f.sx * n; else f.y += f.sy * n;
    } else if (name === 'shift') {
      const p = pairOf(value.replace(/^\s*\{?\s*\(|\)\s*\}?\s*$/g, ''), f);
      if (!p) turn(); else { f.x += f.sx * p[0]; f.y += f.sy * p[1]; }
    } else if (/^(?:rotate(?: around(?: [xyz])?)?|[xy]?slant|cm|[xyz]|reset cm|shift only|rotate fit)$/.test(name || '')) turn();
  }
  return f;
}

/** The two numbers of a place, also where they are an angle and a length; null for others. */
function pairOf(text, frame) {
  const [, first, second] = /^([^,:]+),([^,:]+)$/.exec(text) || [];
  if (first !== undefined) {
    const [x, y] = [lengthOf(first), lengthOf(second)];
    return x === null || y === null || (frame.hasOwnUnits && /[a-z]/.test(text)) ? null : [x, y];
  }
  const [, angle, length] = /^([^,:]+):([^,:]+)$/.exec(text) || [];
  const [a, r] = angle === undefined ? [null, null] : [LENGTH.exec(angle.trim())?.[2] ? null : lengthOf(angle), lengthOf(length)];
  return a === null || r === null || frame.hasOwnUnits ? null : [r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)];
}

/** The place typed in `text` in a frame; `from`: the place it is counted from, behind + and ++. */
function placeOf(text, frame, from = undefined) {
  const p = frame && pairOf(text, frame);
  if (!p || from === null || (from && from.id !== frame.id)) return null;
  return from ? { id: frame.id, isTurned: frame.isTurned, x: from.x + frame.sx * p[0], y: from.y + frame.sy * p[1] } : { id: frame.id, isTurned: frame.isTurned, x: frame.x + frame.sx * p[0], y: frame.y + frame.sy * p[1] };
}

const round = (n) => { const r = Math.round(n * 1e6) / 1e6; return r === 0 ? 0 : r; };
/** The same for the same place. */
const keyOf = (place) => (place ? `${place.id}@${round(place.x)},${round(place.y)}` : null);

module.exports = { expanded, frameOf, placeOf, keyOf, lengthOf };
