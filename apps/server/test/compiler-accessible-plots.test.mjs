/**
 * What is told of a plot against the page itself: each value is looked up by
 * the marks printed at the axes, and something must be drawn there. Readers
 * found values told at 1, 2, 3, 4 where the axis says 20, 45, 80, 96.5; this
 * finds such faults in every plot of the fixtures without one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
// what drawings.js takes from it is listened to: the labels with their places and the words made of them
const plots = require(path.join(access, 'plots.js'));
const { axesIn, nodesAbove, worth } = plots;
let heard = [];
plots.axesIn = (labels, scales, builder) => {
  const words = axesIn(labels, scales, builder);
  if (words.length) heard.push({ labels, words, builder });
  return words;
};
const { tag } = require(path.join(access, 'tag.js'));

const POWERS = { squared: 2, cubed: 3 };
/** The number said: "minus 2 times 10 to the 3", 10k, 40%. Null for a name. */
function numberOf(said) {
  const [all, minus, value, down, power, word, unit] = /^(minus )?(?:([\d.]+)(?: times )?)?(?:10 (?:to the (minus )?(\d+)|(squared|cubed)))?(k|%| percent)?$/.exec(said.trim()) || [];
  if (!all || (value === undefined && !power && !word)) return null;
  const size = Number(value ?? 1) * 10 ** ((down ? -1 : 1) * Number(power || POWERS[word] || 0)) * (unit === 'k' ? 1000 : 1);
  return minus ? -size : size;
}
const middle = (box, i) => (box[i] + box[i + 2]) / 2;

/** From a number to its place on the page, by the marks [number, place]: as even steps, as powers, or only at the marks themselves. */
function placesBy(marks) {
  const at = (v) => marks.find(([w]) => Math.abs(w - v) <= 1e-9 * Math.max(1, Math.abs(v)))?.[1];
  const ways = marks.length < 2 ? [] : [(v) => v, (v) => Math.log(v)].flatMap((way) => {
    const own = marks.map(([v, p]) => [way(v), p]).sort((a, b) => a[0] - b[0]);
    const [[a, p], [b, q]] = [own[0], own.at(-1)];
    const place = (x) => p + ((q - p) / (b - a)) * (x - a);
    return own.every(([x, y]) => Math.abs(place(x) - y) < 1) ? [(v) => place(way(v))] : [];
  });
  return ways.length ? ways : [at];
}

/** Where something is drawn: each corner and end of a line, the middle of each mark, and the middle of each side of a bar. */
function pointsOf(shapes) {
  const out = [];
  for (const { op, path: all } of shapes) {
    if (op === 'n' || !all?.length) continue;
    const ends = all.flatMap((o) => (o.points?.length ? [o.points.at(-1)] : []));
    out.push(...ends);
    const points = all.flatMap((o) => o.points || []);
    if (!points.length) continue;
    const [xs, ys] = [0, 1].map((i) => points.map((p) => p[i]));
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    if (x1 - x0 < 14 && y1 - y0 < 14) out.push([x, y]);
    if (all.length < 6) out.push([x, y1], [x, y0], [x1, y], [x0, y]);
  }
  return out;
}

/** The values told of one plot that nothing is drawn at; null where the marks cannot say. */
function astray(told, labels, points) {
  const [, kind, values, places] = told;
  const marks = ['x', 'y'].map((axis, i) => {
    const named = labels.filter((x) => x.role === `along ${axis}`);
    if (named.length) return { names: new Map(named.map((x) => [x.words(), middle(x.box, i)])) };
    const low = Math.min(...labels.filter((x) => x.role === 'scale' || x.role === 'along x').map((x) => x.box[1]));
    const isLow = (x) => x.box[1] - low < 0.5 * x.size;
    const isUp = labels.some((x) => x.role === 'along x');
    return { ways: placesBy(labels.filter((x) => x.role === 'scale' && (i === 0) === (isLow(x) && !isUp)).map((x) => [numberOf(x.words()) ?? worth(x), middle(x.box, i)])) };
  });
  const placeOf = (said, { names, ways }) => {
    if (names) return names.has(said) ? [names.get(said)] : [];
    const v = numberOf(said);
    return v === null ? [] : ways.map((way) => way(v)).filter((p) => p !== undefined);
  };
  const near = kind === 'bars' ? 40 : 3;
  const results = [[places, values, near, 3], [values, places, 3, near]].map(([across, up, wide, high]) => {
    const all = across.map((a, i) => [`${a}, ${up[i]}`, placeOf(a, marks[0]), placeOf(up[i], marks[1])]);
    if (all.some(([, x, y]) => !x.length || !y.length)) return null;
    return all.filter(([, x, y]) => !points.some(([px, py]) => x.some((v) => Math.abs(v - px) < wide) && y.some((v) => Math.abs(v - py) < high))).map(([name]) => name);
  }).filter(Boolean);
  return results.length ? results.reduce((a, b) => (b.length < a.length ? b : a)) : null;
}

const fixtures = path.join(here, 'fixtures/accessible');
const count = {};
const wrong = [];
for (const name of fs.readdirSync(fixtures)) {
  const dir = path.join(fixtures, name);
  const [pdf, record] = ['main.pdf', 'main.record'].map((f) => path.join(dir, f));
  if (!fs.existsSync(record) || !fs.existsSync(pdf) || !fs.existsSync(path.join(dir, 'main.tex')) || !/\\addplot/.test(fs.readFileSync(path.join(dir, 'main.tex'), 'utf8'))) continue;
  heard = [];
  tag({ pdf: fs.readFileSync(pdf), record: fs.readFileSync(record), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const seen = new Set();
  for (const { labels, words, builder } of heard) {
    // of several plots in one drawing it is not known here which marks are whose
    if (words.length !== 1 || /^panel|panels/.test(words[0])) continue;
    const own = labels.filter((x) => x.role);
    const axis = own.length && nodesAbove(own[0].last, builder).find((n) => n.kind === 'V' && /axis/.test(n.text));
    if (!axis || seen.has(axis)) continue;
    seen.add(axis);
    const points = pointsOf(builder.under(axis).filter((p) => p.stream === own[0].last.stream).flatMap((p) => p.shapes || []));
    const isStacked = words[0].includes('the bars stand one on another');
    let isFirst = true;
    for (const said of words[0].split('; ')) {
      const [, kind, values, places] = /^(line|points|bars|plot)\b.*?, values? (.*) at (.*)$/.exec(said) || [];
      if (!kind) continue;
      // the upper bars of a pile do not begin at the axis
      if (isStacked && !isFirst) continue;
      isFirst = false;
      const [v, p] = [values.split(', '), places.split(', ')];
      if (v.length !== p.length) continue;
      const lost = astray([said, kind, v, p], own, points);
      if (lost) count[name] = (count[name] || 0) + 1;
      if (lost?.length) wrong.push(`${name}: ${said} (nothing at ${lost.join(' and ')})`);
    }
  }
}
eq(wrong, [], 'where a value is told, by the marks of its axes, something is drawn');
check((count['marks-of-an-axis'] || 0) > 11, `the plots of marks-of-an-axis are looked at: ${count['marks-of-an-axis']}`);
check(Object.values(count).reduce((a, b) => a + b, 0) > 20, `so are those of the others: ${JSON.stringify(count)}`);
console.log(`ok: what is told of ${Object.values(count).reduce((a, b) => a + b, 0)} plots stands on the page`);
