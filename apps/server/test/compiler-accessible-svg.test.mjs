/**
 * A page drawn as SVG must not let forms that show forms cost without bound.
 * Empty forms that only show empty ones paint nothing, so the element budget
 * never fires; a global count of forms, as included.js keeps, stops them. A
 * page that draws too many forms becomes a bitmap (svgOf returns null), it is
 * not refused. Time is CPU, not the clock.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { check } from './assert.mjs';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { Stream, name, dict } = require(path.join(access, 'pdf.js'));
const { svgOf } = require(path.join(access, 'svg.js'));

const cpu = (fn) => { const a = process.cpuUsage(); const r = fn(); const d = process.cpuUsage(a); return { ms: (d.user + d.system) / 1000, r }; };
const stream = (entries, bytes) => { const s = new Stream(dict(entries), bytes); s.plain = bytes; return s; };
const pdf = { get: (v) => v, data: (s) => s.plain };
const pageWith = (xobject, content) => ({ dict: dict({ MediaBox: [0, 0, 100, 100], Contents: stream({}, Buffer.from(content)), Resources: dict({ XObject: xobject }) }) });

// a balanced tree of forms: each of levels 0..10 shows the next eight times,
// the last is empty. No path reaches the depth limit and nothing is painted,
// so neither the depth nor the element budget fires; without the form count it
// is 8^11 (~8.6e9) runs. Each form uses the page's resources, so naming the
// next is enough.
const bombForms = {};
for (let k = 0; k <= 11; k++) bombForms['F' + k] = stream({ Subtype: name('Form'), BBox: [0, 0, 1, 1] }, Buffer.from(k < 11 ? `/F${k + 1} Do `.repeat(8) : ''));
const bomb = cpu(() => svgOf(pdf, pageWith(dict(bombForms), '/F0 Do')));
check(bomb.r === null, 'a page of too many forms becomes a bitmap, not a hang');
check(bomb.ms < 2000, 'and it gives up quickly');

// a form that paints is still drawn
const drawn = stream({ Subtype: name('Form'), BBox: [0, 0, 10, 10] }, Buffer.from('0 0 10 10 re f'));
const ok = svgOf(pdf, pageWith(dict({ D: drawn }), '/D Do'));
check(typeof ok === 'string' && ok.includes('<path'), 'a form that paints is still drawn');

console.log('compiler-accessible-svg: ok');
