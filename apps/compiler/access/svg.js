/**
 * A page of lines and areas as SVG. Reads what Ghostscript writes with its
 * text as outlines, and knows paths, colours, clips and forms; for anything
 * else (images, shadings, patterns, blending) it returns null, and the page
 * becomes a bitmap. The SVG is put together from numbers alone: it has no
 * text, no scripts, no styles and no references but to its own clips.
 */
const { Stream } = require('./pdf.js');
const { operators, multiply, PATH } = require('./content.js');

/** A page with more than this is a bitmap: bytes of drawing, elements, forms inside each other. */
const MAX_CONTENT = 3 * 1024 * 1024;
const MAX_ELEMENTS = 20_000;
const MAX_DEPTH = 12;
/** Forms drawn on a page, however shallow: empty ones that only show empty ones draw nothing, so MAX_ELEMENTS does not catch them. */
const MAX_FORMS = 4000;

class NotSimple extends Error {}

const round = (v) => Math.round(v * 100) / 100;
const short = (v) => String(round(v)).replace(/^(-?)0\./, '$1.');
const channel = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
const colour = (list) => {
  if (list.some((v) => typeof v !== 'number') || ![1, 3].includes(list.length)) throw new NotSimple('colour');
  return `#${(list.length === 1 ? [list[0], list[0], list[0]] : list).map(channel).join('')}`;
};

/** The graphics state's settings that change nothing here. */
const HARMLESS = new Set(['Type', 'SA', 'OP', 'op', 'OPM', 'SM', 'AIS', 'TK', 'UCR', 'UCR2', 'BG', 'BG2', 'HT', 'FL', 'RI', 'Name']);
const PAINTS = { S: [0, 1], s: [0, 1, 1], f: [1], F: [1], 'f*': [2], B: [1, 1], 'B*': [2, 1], b: [1, 1, 1], 'b*': [2, 1, 1], n: [] };

class Drawing {
  constructor(pdf, height) {
    this.pdf = pdf;
    this.height = height;
    this.out = [];
    this.clips = new Map();
    this.elements = 0;
    this.forms = 0;
    this.open = null;
  }

  /** Ends the group of paths that look the same. */
  endGroup() { if (this.open) this.out.push('</g>'); this.open = null; }

  put(style, d) {
    if (++this.elements > MAX_ELEMENTS) throw new NotSimple('elements');
    if (this.open !== style) { this.endGroup(); this.out.push(`<g ${style}>`); this.open = style; }
    this.out.push(`<path d="${d}"/>`);
  }

  clip(up, d, evenOdd) {
    const key = `${up} ${evenOdd} ${d}`;
    if (!this.clips.has(key)) this.clips.set(key, { id: this.clips.size + 1, up, d, evenOdd });
    return this.clips.get(key).id;
  }

  run(bytes, resources, state, depth) {
    if (depth > MAX_DEPTH || bytes.length > MAX_CONTENT) throw new NotSimple('size');
    const { pdf } = this;
    const saved = [];
    let s = { ...state };
    let path = '';
    let [x, y] = [0, 0];
    let [startX, startY] = [0, 0];
    let clipping = 0;
    const at = (a, b) => [round(a * s.m[0] + b * s.m[2] + s.m[4]), round(this.height - (a * s.m[1] + b * s.m[3] + s.m[5]))];
    const move = ([a, b]) => { path += `M${short(a)} ${short(b)}`; [x, y] = [startX, startY] = [a, b]; };
    const by = (letter, points) => {
      path += letter + points.map(([a, b]) => `${short(a - x)} ${short(b - y)}`).join(' ');
      [x, y] = points[points.length - 1];
    };
    const close = () => { path += 'z'; [x, y] = [startX, startY]; };
    const scale = () => {
      const [a, b, c, d] = s.m;
      const [first, second] = [Math.hypot(a, b), Math.hypot(c, d)];
      if (Math.abs(first - second) > 0.02 * Math.max(first, second) || Math.abs(a * c + b * d) > 0.02 * first * second) throw new NotSimple('a pen that is not round');
      return first;
    };
    for (const { op, args } of operators(bytes)) {
      const n = PATH.has(op) || ['cm', 'w', 'J', 'j', 'M'].includes(op) ? args : null;
      if (n?.some((v) => !Number.isFinite(v))) throw new NotSimple('numbers');
      switch (op) {
        case 'q': saved.push({ ...s }); break;
        case 'Q': if (saved.length) s = saved.pop(); break;
        case 'cm': s.m = multiply(n, s.m); break;
        case 'w': s.width = n[0]; break;
        case 'J': s.cap = n[0]; break;
        case 'j': s.join = n[0]; break;
        case 'M': s.miter = n[0]; break;
        case 'd': s.dash = [args[0].map(Number), Number(args[1])]; break;
        case 'i': case 'ri': case 'BMC': case 'BDC': case 'EMC': case 'MP': case 'DP': break;
        case 'g': case 'rg': s.fill = colour(args); break;
        case 'G': case 'RG': s.stroke = colour(args); break;
        case 'cs': case 'CS':
          if (!['DeviceGray', 'DeviceRGB'].includes(args[0]?.name)) throw new NotSimple('colour space');
          s[op === 'cs' ? 'fill' : 'stroke'] = '#000000';
          break;
        case 'sc': case 'scn': s.fill = colour(args); break;
        case 'SC': case 'SCN': s.stroke = colour(args); break;
        case 'gs': this.settings(pdf.get(pdf.get(resources.get('ExtGState'))?.get(args[0]?.name)), s); break;
        case 'm': move(at(n[0], n[1])); break;
        case 'l': by('l', [at(n[0], n[1])]); break;
        case 'c': by('c', [at(n[0], n[1]), at(n[2], n[3]), at(n[4], n[5])]); break;
        case 'v': by('c', [[x, y], at(n[0], n[1]), at(n[2], n[3])]); break;
        case 'y': by('c', [at(n[0], n[1]), at(n[2], n[3]), at(n[2], n[3])]); break;
        case 'h': close(); break;
        case 're': {
          const [a, b, w, h] = n;
          move(at(a, b));
          for (const p of [[a + w, b], [a + w, b + h], [a, b + h]]) by('l', [at(...p)]);
          close();
          break;
        }
        case 'W': clipping = 1; break;
        case 'W*': clipping = 2; break;
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
          const [fill, stroke, closes] = PAINTS[op];
          if (closes) close();
          if (path && (fill || stroke)) this.put(this.style(s, fill, stroke && scale()), path);
          if (clipping) s.clip = this.clip(s.clip, path || 'M0 0', clipping === 2);
          clipping = 0;
          path = '';
          break;
        }
        case 'Do': this.form(pdf.get(pdf.get(resources.get('XObject'))?.get(args[0]?.name)), resources, s, depth); break;
        default: throw new NotSimple(op);
      }
    }
  }

  settings(d, s) {
    for (const [key, value] of d || []) {
      const v = this.pdf.get(value);
      if (key === 'CA') s.strokeAlpha = v;
      else if (key === 'ca') s.fillAlpha = v;
      else if (key === 'LW') s.width = v;
      else if (key === 'LC') s.cap = v;
      else if (key === 'LJ') s.join = v;
      else if (key === 'ML') s.miter = v;
      else if (!(HARMLESS.has(key) || (key === 'SMask' && v?.name === 'None') || (key === 'BM' && ['Normal', 'Compatible'].includes(v?.name)) || (/^TR2?$/.test(key) && v?.name))) throw new NotSimple(key);
    }
  }

  form(x, resources, s, depth) {
    const { pdf } = this;
    if (++this.forms > MAX_FORMS) throw new NotSimple('forms');
    if (!(x instanceof Stream) || pdf.get(x.dict.get('Subtype'))?.name !== 'Form') throw new NotSimple('image');
    const matrix = (pdf.get(x.dict.get('Matrix')) || [1, 0, 0, 1, 0, 0]).map((v) => pdf.get(v));
    const inner = { ...s, m: multiply(matrix, s.m) };
    const box = (pdf.get(x.dict.get('BBox')) || []).map((v) => pdf.get(v));
    const group = x.dict.has('Group') && s.fillAlpha < 1;
    if (group) {
      this.endGroup();
      this.out.push(`<g opacity="${short(s.fillAlpha)}">`);
      inner.fillAlpha = inner.strokeAlpha = 1;
    }
    const before = Buffer.from(`${box[0]} ${box[1]} ${box[2] - box[0]} ${box[3] - box[1]} re W n\n`);
    this.run(Buffer.concat([before, pdf.data(x)]), pdf.get(x.dict.get('Resources')) || resources, inner, depth + 1);
    if (group) { this.endGroup(); this.out.push('</g>'); }
  }

  style(s, fill, stroke) {
    const out = [`fill="${fill ? s.fill : 'none'}"`];
    if (fill === 2) out.push('fill-rule="evenodd"');
    if (fill && s.fillAlpha < 1) out.push(`fill-opacity="${short(s.fillAlpha)}"`);
    if (stroke) {
      // PDF draws a line without width as thin as it can
      out.push(`stroke="${s.stroke}" stroke-width="${short(Math.max(s.width * stroke, 0.35))}"`);
      if (s.cap) out.push(`stroke-linecap="${s.cap === 1 ? 'round' : 'square'}"`);
      if (s.join) out.push(`stroke-linejoin="${s.join === 1 ? 'round' : 'bevel'}"`);
      else if (s.miter !== 4) out.push(`stroke-miterlimit="${short(Math.max(1, s.miter))}"`);
      const [dash, phase] = s.dash;
      if (dash.some((v) => v > 0) && dash.every((v) => v >= 0)) out.push(`stroke-dasharray="${dash.map((v) => short(v * stroke)).join(' ')}"${phase ? ` stroke-dashoffset="${short(phase * stroke)}"` : ''}`);
      if (s.strokeAlpha < 1) out.push(`stroke-opacity="${short(s.strokeAlpha)}"`);
    }
    if (s.clip) out.push(`clip-path="url(#c${s.clip})"`);
    return out.join(' ');
  }
}

/** The SVG of a page whose box begins at 0 0, or null. */
function svgOf(pdf, page) {
  const [, , width, height] = pdf.get(page.dict.get('MediaBox')).map((v) => pdf.get(v));
  const drawing = new Drawing(pdf, height);
  try {
    const contents = [pdf.get(page.dict.get('Contents'))].flat().map((v) => pdf.get(v)).filter((v) => v instanceof Stream);
    drawing.run(Buffer.concat(contents.flatMap((c) => [pdf.data(c), Buffer.from('\n')])), pdf.get(page.dict.get('Resources')) || new Map(), {
      m: [1, 0, 0, 1, 0, 0], fill: '#000000', stroke: '#000000', fillAlpha: 1, strokeAlpha: 1, width: 1, cap: 0, join: 0, miter: 10, dash: [[], 0], clip: 0,
    }, 0);
  } catch (err) {
    if (err instanceof NotSimple) return null;
    throw err;
  }
  drawing.endGroup();
  if (!drawing.elements) return null;
  const clips = [...drawing.clips.values()].map(({ id, up, d, evenOdd }) => `<clipPath id="c${id}"${up ? ` clip-path="url(#c${up})"` : ''}><path d="${d}"${evenOdd ? ' clip-rule="evenodd"' : ''}/></clipPath>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${short(width)} ${short(height)}" width="${short(width)}" height="${short(height)}">${clips ? `<defs>${clips}</defs>` : ''}${drawing.out.join('')}</svg>`;
}

module.exports = { svgOf };
