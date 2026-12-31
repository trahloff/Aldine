/**
 * Small marks in a line that explain a colour: the line or the square before a
 * name in a legend, the dot in a caption. They are named by their colour and
 * their shape, so that nobody has to describe them and nobody misses them.
 */
const { isText } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');

/** In times the size of the text beside it: how large a mark may be, how far from its words, how thin a line may be. */
const LONGEST = 4;
const HIGHEST = 1.6;
const NEAR = 1.5;
/** A colour with less than this between its strongest and its weakest part is a grey. */
const COLOURED = 0.2;

/** By the hue in degrees, up to which each goes. */
const HUES = [[14, 'red'], [42, 'orange'], [68, 'yellow'], [165, 'green'], [195, 'turquoise'], [255, 'blue'], [310, 'purple'], [345, 'pink'], [360, 'red']];

/** What a colour is called: [red, green, blue] from 0 to 1; null for greys and for none. */
function nameOfColour(rgb) {
  if (!rgb) return null;
  const [most, least] = [maxOf(rgb), minOf(rgb)];
  const span = most - least;
  if (span < COLOURED) return null;
  const [r, g, b] = rgb;
  const sixth = most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const hue = HUES.find(([to]) => sixth * 60 <= to)[1];
  const light = (most + least) / 2;
  if (hue === 'orange' && light < 0.42) return 'brown';
  return `${light > 0.75 ? 'light ' : light < 0.35 ? 'dark ' : ''}${hue}`;
}

const sizeOf = (box) => [box[2] - box[0], box[3] - box[1]];
const boxOf = (points) => [minOf(points.map((p) => p[0])), minOf(points.map((p) => p[1])), maxOf(points.map((p) => p[0])), maxOf(points.map((p) => p[1]))];
const isNear = (a, b, by) => Math.abs(a - b) < by;

/** What a rectangle of this size is called; null for one that stands upright, as the rules between columns do. */
function rectangle([width, height]) {
  if (width > 3 * height) return 'line';
  if (height > 3 * width) return null;
  return width < 1.25 * height && height < 1.25 * width ? 'square' : 'rectangle';
}

/** Solid, dashed, dotted: what comes before the word line; null when nobody can say. */
function kindOfLine({ dashes: lengths = [], width }) {
  if (!lengths.length) return '';
  const drawn = lengths.filter((_, i) => i % 2 === 0);
  const dots = drawn.filter((n) => n <= 1.3 * width).length;
  if (dots === drawn.length) return 'dotted ';
  return dots ? (drawn.length === 2 ? 'dash-dotted ' : null) : 'dashed ';
}

/** A path without the moves from which nothing is drawn. */
const drawn = (path) => path.filter((x, i) => x.op !== 'm' || /^[lcvy]$/.test(path[i + 1]?.op || ''));

/** What something drawn at once is: one of the simple shapes when that is certain, or null. */
function shapeOf(shape) {
  const found = outline(shape);
  return found && !found.endsWith('line') && /^[sS]$/.test(shape.op) ? `open ${found}` : found;
}

function outline(shape) {
  const { op } = shape;
  const parts = drawn(shape.path);
  const points = parts.flatMap((x) => (x.op === 'h' ? [] : [x.points.at(-1)]));
  const ops = parts.map((x) => x.op).join('');
  if (ops === 're') return rectangle(sizeOf(boxOf(parts[0].points)));
  if (points.length < 2) return null;
  const box = boxOf(points);
  const [width, height] = sizeOf(box);
  if (/^mc{4,}h?$/.test(ops)) {
    const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    return isNear(width, height, 0.1 * width) && points.every((p) => isNear(Math.hypot(p[0] - x, p[1] - y), width / 2, 0.05 * width)) ? 'circle' : null;
  }
  if (!/^(ml+h?)+$/.test(ops)) return null;
  // a line level with the text, maybe in pieces
  if (height < 0.05 * width && /^[sS]$/.test(op)) { const kind = kindOfLine(shape); return kind === null ? null : `${kind}line`; }
  if (!/^ml+h?$/.test(ops)) return null;
  const isSame = (a, b) => isNear(a[0], b[0], 0.01 * (width + height)) && isNear(a[1], b[1], 0.01 * (width + height));
  const corners = points.filter((p, i) => !i || !isSame(p, points[i - 1]));
  const isBack = corners.length > 2 && isSame(corners[0], corners.at(-1));
  if (isBack) corners.pop();
  if (!isBack && !ops.endsWith('h') && op === 'S') return null;
  if (corners.length === 4 && corners.every(([x, y]) => (isNear(x, box[0], 0.02 * width) || isNear(x, box[2], 0.02 * width)) && (isNear(y, box[1], 0.02 * height) || isNear(y, box[3], 0.02 * height)))) return rectangle([width, height]);
  if (corners.length === 4 && corners.every(([x, y]) => isNear(x, (box[0] + box[2]) / 2, 0.05 * width) !== isNear(y, (box[1] + box[3]) / 2, 0.05 * height))) return 'diamond';
  return corners.length === 3 ? 'triangle' : null;
}

/** The place of what a shape draws. */
const placeOf = ({ path }) => boxOf(drawn(path).flatMap((x) => x.points));

/** What some shapes are together: one, or one with a border, or a line with a mark in its middle. */
function shapeOfAll(shapes) {
  if (!shapes.length || shapes.some((x) => !x.path?.length)) return null;
  const names = shapes.map(shapeOf);
  if (names.includes(null)) return null;
  const same = (i, k) => names[i] === names[k] && placeOf(shapes[i]).every((v, n) => isNear(v, placeOf(shapes[k])[n], 1));
  const [line, mark] = [names.findIndex((n) => n.endsWith('line')), names.findIndex((n) => !n.endsWith('line'))];
  if (names.every((_, i) => same(i, 0))) return names[0];
  if (line < 0 || mark < 0 || !names.every((_, i) => same(i, line) || same(i, mark))) return null;
  const [a, b] = [placeOf(shapes[line]), placeOf(shapes[mark])];
  return [0, 1].every((n) => isNear(a[n] + a[n + 2], b[n] + b[n + 2], 0.3 * (b[3] - b[1]))) ? `${names[line]} with ${names[mark].startsWith('open') ? 'an' : 'a'} ${names[mark]}` : null;
}

const WAYS = ['right', 'up right', 'up', 'up left', 'left', 'down left', 'down', 'down right'];
const BOTH_WAYS = { right: 'left right arrow', up: 'up down arrow' };

/** An arrow drawn by hand: one straight stroke with a tip at one end or at both, "down arrow"; null for all else, so for a bar or a hook at an end. */
function arrowOf(shapes) {
  if (shapes.length < 2 || shapes.length > 3 || shapes.some((x) => !x.path?.length || x.dashes?.length)) return null;
  const isStroke = (x) => /^[sS]$/.test(x.op) && drawn(x.path).map((y) => y.op).join('') === 'ml';
  const strokes = shapes.filter(isStroke);
  if (strokes.length !== 1) return null;
  const [from, to] = drawn(strokes[0].path).map((x) => x.points.at(-1));
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (!length) return null;
  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const ends = shapes.filter((x) => x !== strokes[0]).map((x) => {
    // along the stroke, and off it
    const points = drawn(x.path).flatMap((y) => (y.op === 'h' ? [] : [y.points.at(-1)])).map(([a, b]) => [(a - from[0]) * ux + (b - from[1]) * uy, (b - from[1]) * ux - (a - from[0]) * uy]);
    if (points.length < 3) return 0;
    const [near, low, far, high] = boxOf(points);
    const wide = high - low;
    if (wide > 1.5 * length || !isNear(low, -high, 0.1 * wide)) return 0;
    const end = near + far > length ? 1 : -1;
    const tip = end > 0 ? far : near;
    // a tip comes to a point on the stroke, and is wide only behind it
    const isPointed = points.every(([a, b]) => Math.abs(b) < 0.1 * wide || Math.abs(a - tip) > 0.2 * wide) && points.some(([a, b]) => isNear(a, tip, 0.05 * wide) && Math.abs(b) < 0.1 * wide);
    return isPointed && isNear(tip, end > 0 ? length : 0, wide) ? end : 0;
  });
  if (ends.includes(0) || (ends.length === 2 && ends[0] === ends[1])) return null;
  const angle = Math.atan2(uy * ends[0], ux * ends[0]) / (Math.PI / 4);
  if (!isNear(angle, Math.round(angle), 0.25)) return null;
  const way = WAYS[(Math.round(angle) + 8) % 8];
  if (ends.length === 1) return `${way} arrow`;
  return BOTH_WAYS[way] || BOTH_WAYS[WAYS[(WAYS.indexOf(way) + 4) % 8]] || null;
}

/** What a mark made of `pieces` is called, by its colour and shape, an arrow by its way alone, when it stands beside words in their line; null when it is no key, or when that is not certain. `text`: the words of its page. */
function nameOfKey(pieces, text) {
  const boxes = pieces.map((p) => p.box).filter(Boolean);
  const shapes = pieces.flatMap((p) => p.shapes || []);
  const colours = shapes.map((x) => nameOfColour(x.colour));
  const [colour] = colours;
  const arrow = arrowOf(shapes);
  // a mark on a line is often a little darker than the line
  if (!boxes.length || !(colour || arrow) || new Set(colours.map((c) => c?.replace(/^(light|dark) /, '').replace('brown', 'orange'))).size > 1) return null;
  const box = boxAround(boxes);
  const shape = pieces.length > 2 && dashes(pieces, 0).length === pieces.length ? 'dashed line' : arrow || shapeOfAll(shapes);
  if (!shape) return null;
  const [x0, y0, x1, y1] = box;
  const line = text.filter((t) => !t.turned && t.px !== undefined && t.py < y1 + (y1 - y0 < 0.4 * t.size ? 0.3 : -0.1) * t.size && t.py + 0.9 * t.size > y0);
  // what lies below or behind words is an underline or their ground; what is higher than a line may reach up to the line above
  if (line.some((t) => t.px2 > x0 + 0.1 * t.size && t.px < x1 - 0.1 * t.size)) return null;
  const gap = (t) => (t.px >= x1 - 0.1 * t.size ? t.px - x1 : x0 - t.px2);
  return line.some((t) => gap(t) < NEAR * t.size && x1 - x0 <= LONGEST * t.size && y1 - y0 <= HIGHEST * t.size) ? (arrow || `${colour} ${shape}`) : null;
}

/** The rules from `i` on that are one dashed line: of one colour and size, in a row with even gaps. */
function dashes(pieces, i) {
  const ink = (p) => (p.shapes || []).map((x) => x.colour).join();
  const run = [pieces[i]];
  for (const p of pieces.slice(i + 1)) {
    if (isText(p)) break;
    if (p.kind !== 'R' || !p.box) continue;
    const [a, b] = [run.at(-1).box, p.box];
    const isNext = p.stream === run[0].stream && ink(p) === ink(run[0]) && Math.abs(b[1] - a[1]) < 0.1 && Math.abs((b[3] - b[1]) - (a[3] - a[1])) < 0.1
      && Math.abs((b[2] - b[0]) - (a[2] - a[0])) < 0.1 && b[0] > a[2] && b[0] - a[2] < 3 * (a[2] - a[0]);
    if (!isNext) break;
    run.push(p);
  }
  return run.length > 2 ? run : [pieces[i]];
}

/** Whether two keys of one name look the same: a reader who sees them would not tell them apart. */
function lookAlike(a, b) {
  const [one, other] = [a, b].map((pieces) => pieces.flatMap((p) => p.shapes || [])[0]);
  const isRule = (x) => x.op === 'f';
  const near = (x, y, by) => x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < by);
  return near(one.colour, other.colour, 0.06) && near(one.dashes, other.dashes, 0.5)
    && (isRule(one) || isRule(other) || Math.max(one.width, other.width) < 1.5 * Math.min(one.width, other.width) + 0.01);
}

/** The word for a sign a screen reader would otherwise keep to itself, by its code; null for anything else. Kept in step with build.js SIGN_NAMES. */
const SIGN_WORDS = new Map([
  ...[0x2705, 0x2713, 0x2714, 0x1f5f8].map((c) => [c, 'check mark']),
  ...[0x2613, 0x2715, 0x2716, 0x2717, 0x2718, 0x274c, 0x1f5d9, 0x1f5f4].map((c) => [c, 'cross']),
]);
function signWord(text) {
  if (!text || [...text].length !== 1) return null;
  return SIGN_WORDS.get(text.codePointAt(0)) || null;
}

/** The look of a lone drawing that is one simple shape, as a mark in a cell, with no words beside it; null when it is no such sign. `pieces`: the drawing's pieces. */
function loneShapeName(pieces) {
  if (!pieces.length || pieces.some(isText)) return null;
  const shapes = pieces.flatMap((p) => p.shapes || []);
  return shapes.length ? arrowOf(shapes) || shapeOfAll(shapes) : null;
}

/** The basic colour a lone sign is painted in: red, green, …; null for black, a grey, or none. For a drawing by its fill, for a glyph by its ink. */
function signColour(pieces) {
  const shape = pieces.flatMap((p) => p.shapes || [])[0];
  if (shape) return nameOfColour(shape.colour)?.replace(/^(light|dark) /, '').replace('brown', 'orange') || null;
  const inked = pieces.find((p) => p.ink);
  return inked ? nameOfColour(inked.ink)?.replace(/^(light|dark) /, '').replace('brown', 'orange') || null : null;
}

module.exports = { lookAlike, nameOfKey, nameOfColour, dashes, shapeOfAll, signWord, loneShapeName, signColour };
