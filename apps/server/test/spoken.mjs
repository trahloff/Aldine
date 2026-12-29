/**
 * Reads a tagged PDF as a screen reader does: by its structure tree, with the
 * words its fonts give the marked content. Knows nothing of how the tags came
 * about, so that what it reads can be compared with what a person expects.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { Pdf, Str, Ref, textOfString } = require(path.join(access, 'pdf.js'));
const { operators } = require(path.join(access, 'content.js'));

/** A ToUnicode table as Map code -> text. */
function meanings(cmap) {
  const text = (hex) => Buffer.from(hex, 'hex').swap16().toString('utf16le');
  const out = new Map();
  for (const [, body] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const [, code, u] of body.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi)) out.set(parseInt(code, 16), text(u));
  for (const [, body] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, a, b, u] of body.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>\s*<([\da-f]+)>/gi)) {
      for (let c = parseInt(a, 16), n = parseInt(u, 16); c <= parseInt(b, 16); c++, n++) out.set(c, text(n.toString(16).padStart(u.length, '0')));
    }
  }
  return out;
}

const LINES = /^(P|H\d?|LBody|Lbl|TH|TD|Caption|Note|Figure|TOCI)$/;

/** The lines read: ['P words', …], a line for each block that has words. */
export function spoken(bytes) {
  const pdf = new Pdf(bytes);
  const get = (v) => pdf.get(v);
  const fonts = new Map();
  /** Page object number -> MCID -> words. */
  const marked = new Map();
  for (const page of pdf.pages()) {
    const words = [];
    const open = [];
    const named = get(get(page.dict.get('Resources'))?.get('Font')) || new Map();
    let font = null;
    const add = (s) => { const id = open.findLast((x) => x !== null); if (id !== undefined) words[id] = (words[id] || '') + s; };
    const contents = get(page.dict.get('Contents'));
    for (const c of Array.isArray(contents) ? contents : [page.dict.get('Contents')]) {
      for (const o of operators(pdf.data(get(c)))) {
        if (o.op === 'BDC' || o.op === 'BMC') open.push(o.args[1] instanceof Map && o.args[1].has('MCID') ? o.args[1].get('MCID') : null);
        else if (o.op === 'EMC') open.pop();
        else if (o.op === 'Tf') {
          const f = get(named.get(o.args[0].name));
          if (!fonts.has(f)) fonts.set(f, meanings(pdf.data(get(f.get('ToUnicode'))).toString('latin1')));
          font = fonts.get(f);
        } else if (o.op === 'Tj' || o.op === 'TJ') for (const s of o.args[0] instanceof Str ? [o.args[0]] : o.args[0]) if (s instanceof Str) for (const b of s.bytes) add(font.get(b) ?? '\ufffd');
      }
    }
    marked.set(page.ref.num, words);
  }

  const lines = [];
  let line = null;
  const say = (words) => { if (!line) lines.push(line = ['?', '']); line[1] += words; };
  const read = (v, page) => {
    const x = get(v);
    if (typeof x === 'number') { say(marked.get(page)?.[x] || ''); return; }
    if (Array.isArray(x)) { for (const k of x) read(k, page); return; }
    if (!(x instanceof Map) || get(x.get('Type'))?.name === 'OBJR') return;
    const at = x.get('Pg') instanceof Ref ? x.get('Pg').num : page;
    if (get(x.get('Type'))?.name === 'MCR') { say(marked.get(at)?.[x.get('MCID')] || ''); return; }
    const role = get(x.get('S'))?.name;
    const own = LINES.test(role || '');
    const around = line;
    if (own) lines.push(line = [role, '']);
    const told = get(x.get('Alt')) || get(x.get('ActualText'));
    if (told instanceof Str) say(` ${textOfString(told)} `);
    else read(x.get('K'), at);
    // words behind an inner block go on in the outer one
    if (own) line = around;
  };
  read(get(pdf.root().get('StructTreeRoot')).get('K'), null);
  return lines.map(([role, words]) => `${role} ${words.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim()}`).filter((l) => l.includes(' ') && !/ $/.test(l));
}
