/**
 * What is drawn beside lines, arrows and labels, to be named as not told:
 * coloured areas, bars and marked points. Only what is surely one of these; a
 * list of what is missing that names something else is worse than a short one.
 */
const { isText, isImage } = require('./elements.js');
const { boxAround, maxOf, minOf } = require('./lists.js');

/** How long an area that leads from one thing to another is at least, in points; the band around a line is longer. */
const BAND = 15;
const AROUND = 40;

/** The paths that are painted. PGF goes to the middle of a circle first, and back to where it began: places without a line. */
const ofPaths = function* (pieces) {
  for (const p of pieces) for (const s of p.shapes || []) {
    const path = (s.path || []).filter((o, i, all) => o.op !== 'm' || (i + 1 < all.length && all[i + 1].op !== 'm'));
    if (path.length) yield { ...s, path };
  }
};
const isFilled = ({ op }) => /^[fFbB]/.test(op);
const isWhite = ({ colour }) => !colour || colour.every((v) => v > 0.97);

/** Whether areas with bent sides lead from one thing to another, as the bands between the bars of a flow chart: no blot, no circle and no box with round corners. */
function isBand({ path, op }) {
  if (!isFilled({ op }) || path.length > 12) return false;
  const ends = path.flatMap((o) => (o.points?.length ? [o.points.at(-1)] : []));
  const [width, height] = [0, 1].map((i) => maxOf(ends.map((q) => q[i])) - minOf(ends.map((q) => q[i])));
  let from = null;
  let bends = 0;
  for (const o of path) { const to = o.points?.at(-1); if (o.op === 'c' && from && Math.abs(to[0] - from[0]) > 0.8 * width) bends++; if (to) from = to; }
  return bends === 2 && width > BAND && height > 2 && path.some((o) => o.op === 'l');
}

/** Whether an area lies around a line of many points: there along its upper edge and back along the lower one. */
function isAround(shape) {
  const { path } = shape;
  if (!isFilled(shape) || isWhite(shape) || path.length < 8 || path.filter((o) => o.op === 'm').length !== 1 || path.some((o) => o.op === 're')) return false;
  const points = path.flatMap((o) => (o.points?.length ? [o.points.at(-1)] : []));
  const [x0, y0, x1, y1] = boxAround(points.map(([x, y]) => [x, y, x, y]));
  if (x1 - x0 < AROUND || y1 - y0 < 2) return false;
  // a box with round corners: all its lines are level or upright
  const lines = path.flatMap((o, i) => (o.op === 'l' && path[i - 1]?.points?.length ? [[path[i - 1].points.at(-1), o.points.at(-1)]] : []));
  if (lines.length && path.filter((o) => o.op === 'c').length < 9 && lines.every(([a, b]) => Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) < 0.05)) return false;
  // to one end and back, each way without a turn
  const ways = points.slice(1).map(([x], i) => Math.sign(Math.round((x - points[i][0]) * 50))).filter(Boolean);
  const turns = ways.filter((w, i) => i && w !== ways[i - 1]).length;
  return ways.length > 5 && turns < 3 && Math.min(ways.filter((w) => w > 0).length, ways.filter((w) => w < 0).length) > 2;
}

const isIn = ([x, y], b) => x > b[0] && x < b[2] && y > b[1] && y < b[3];
const middleOf = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];

/** Whether a bent area holds three labels or more, as the sets of a diagram do; the box of one label holds one. */
function isAroundMany(shape, labels) {
  if (shape.op === 'n' || shape.path.filter((o) => o.op === 'c').length < 4 || shape.path.some((o) => o.op === 'l')) return false;
  const box = boxAround(shape.path.flatMap((o) => (o.points?.length ? [o.points.at(-1)] : [])).map(([x, y]) => [x, y, x, y]));
  return box[2] - box[0] > AROUND && labels.filter((x) => isIn(middleOf(x.box), box)).length > 2;
}

/** The box of a rectangle that stands level and is filled; null for others. */
function rectangleOf(shape) {
  if (!isFilled(shape)) return null;
  const points = shape.path.flatMap((o) => o.points || []);
  if ((points.length < 4 && !shape.path.every((o) => o.op === 're')) || points.length < 2 || points.length > 5 || shape.path.some((o) => o.op === 'c')) return null;
  const box = boxAround(points.map(([x, y]) => [x, y, x, y]));
  return points.every(([x, y]) => [box[0], box[2]].some((v) => Math.abs(v - x) < 0.05) && [box[1], box[3]].some((v) => Math.abs(v - y) < 0.05)) ? box : null;
}

/** The same for one whose corners are a little round. */
function roundedOf(shape) {
  const bends = shape.path.filter((o) => o.op === 'c').length;
  if (!isFilled(shape) || !bends || bends > 4 || shape.path.length > 14) return null;
  const box = boxAround(shape.path.flatMap((o) => o.points || []).map(([x, y]) => [x, y, x, y]));
  let from = null;
  for (const o of shape.path) {
    const to = o.points?.at(-1);
    if (from && to) {
      const [x, y] = [Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])];
      if (o.op === 'l' ? Math.min(x, y) > 0.05 : Math.max(x, y) > 0.51 * Math.min(box[2] - box[0], box[3] - box[1])) return null;
    }
    if (to) from = to;
  }
  return box;
}

/** Whether bars are drawn: three or more of the same width on one line, of three heights at least, and without words in them. */
function hasBars(shapes, labels) {
  const boxes = shapes.map((s) => rectangleOf(s) || roundedOf(s)).filter((b) => b && b[2] - b[0] > 0.8 && b[3] - b[1] > 0.3);
  if (boxes.length > MOST) return false;
  return [0, 1].some((i) => {
    const wide = (b) => b[i + 2] - b[i];
    const groups = [];
    for (const b of boxes) { const own = groups.find(([a]) => Math.abs(a[1 - i] - b[1 - i]) < 0.1 && Math.abs(wide(a) - wide(b)) < 0.1); if (own) own.push(b); else groups.push([b]); }
    return groups.some((g) => {
      const own = g.sort((a, b) => a[i] - b[i]);
      const heights = new Set(own.map((b) => Math.round(2 * (b[3 - i] - b[1 - i]))));
      return own.length > 2 && heights.size > 2 && own.every((b, n) => !n || b[i] > own[n - 1][i + 2] - 0.2) && !own.some((b) => labels.some((x) => x.kind === 'words' && x.box[0] > b[0] - 1 && x.box[2] < b[2] + 1 && x.box[1] > b[1] - 1 && x.box[3] < b[3] + 1));
    });
  });
}
const MOST = 400;
/** In points: a rectangle as wide and high as this, filled with a colour, is an area. */
const SHADED = 20;
/** In points: a wider circle around a point is no ring that marks it. */
const WIDEST_RING = 25;
/** An empty circle wider than this, in points, may be a shape of its own. */
const WIDE = 7.5;

/** What small discs or squares, which no letter stands in, are: 'marked points are', 'a marked point is' or 'a circle is' for a single one, or null. Wide empty ones are points only where three are alike or one has a name. */
function pointsIn(shapes, labels) {
  const discs = [];
  const rounds = [];
  for (const s of shapes) {
    const square = s.path.length < 7 && rectangleOf(s);
    if (s.op === 'n' || (!square && (s.path.length > 7 || s.path.filter((o) => o.op === 'c').length !== 4))) continue;
    const box = boxAround(s.path.flatMap((o) => o.points || []).map(([x, y]) => [x, y, x, y]));
    const [wide, high] = [box[2] - box[0], box[3] - box[1]];
    if (!square && Math.abs(wide - high) < 0.1 && wide < WIDEST_RING) rounds.push(box);
    // a point of a drawing that is pressed flat
    const isFlat = isFilled(s) && !isWhite(s) && !square && Math.max(wide, high) < 8 && Math.min(wide, high) > 0.7 * Math.max(wide, high);
    const isSmall = (Math.abs(wide - high) < 0.1 || isFlat) && wide > 1.5 && wide < 12;
    // empty ones have an edge
    if (isSmall && !(isFilled(s) && isWhite(s) && !/[bB]/.test(s.op)) && !labels.some((x) => isIn(middleOf(x.box), box) || isIn(middleOf(box), x.box))) discs.push(Object.assign(box, { isSquare: !!square, isWide: wide > WIDE && !(isFilled(s) && !isWhite(s)) }));
  }
  // circles that stand among others with letters in them are nodes without a name
  const holds = (b) => labels.some((x) => isIn(middleOf(x.box), b));
  const isLikeNamed = (b) => b[2] - b[0] >= 12 && !holds(b) && rounds.some((o) => o !== b && Math.abs((o[2] - o[0]) - (b[2] - b[0])) < 0.3 && holds(o)) && !labels.some((x) => isIn(middleOf(b), x.box));
  const nameless = new Set(rounds.filter(isLikeNamed).map((b) => `${Math.round(b[0] + b[2])} ${Math.round(b[1] + b[3])}`));
  if (nameless.size) return nameless.size > 1 || discs.length ? 'marked points are' : 'a marked point is';
  // a square before words is the colour of an entry in a legend
  const isSample = (b) => b.isSquare && labels.some((x) => x.kind === 'words' && x.box[0] > b[2] - 0.5 && x.box[0] - b[2] < 1.2 * x.size && (b[1] + b[3]) / 2 > x.box[1] - 0.2 * x.size && (b[1] + b[3]) / 2 < x.box[3] + 0.2 * x.size);
  if (discs.length > 1 && discs.every(isSample)) return null;
  const places = new Set(discs.map((b) => `${Math.round(b[0] + b[2])} ${Math.round(b[1] + b[3])}`));
  if (!places.size) return null;
  if (places.size === 1) return discs.some((b) => !b.isWide) ? 'a marked point is' : 'a circle is';
  const isNamed = (b) => labels.some((x) => x.kind && Math.max(x.box[0] - b[2], b[0] - x.box[2], x.box[1] - b[3], b[1] - x.box[3]) < 0.8 * x.size);
  const areAlike = (b) => new Set(discs.filter((o) => Math.abs((o[2] - o[0]) - (b[2] - b[0])) < 0.2).map((o) => `${Math.round(o[0])} ${Math.round(o[1])}`)).size > 2;
  if (discs.every((b) => b.isWide) && !discs.some(isNamed) && !areAlike(discs[0])) return null;
  // the places that lines are told to lead to are these points
  // unless some have a ring
  const hasRing = (b) => rounds.some((o) => o[2] - o[0] > b[2] - b[0] + 1 && Math.abs(o[0] + o[2] - b[0] - b[2]) < 0.2 && Math.abs(o[1] + o[3] - b[1] - b[3]) < 0.2);
  if (places.size <= labels.filter((x) => x.isNamed).length && new Set(discs.map(hasRing)).size < 2) return null;
  // three in a line at the same distance go on: they are dots
  const at = discs.map((b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
  const isRow = places.size === 3 && Math.hypot(at[0][0] + at.at(-1)[0] - 2 * at[1][0], at[0][1] + at.at(-1)[1] - 2 * at[1][1]) < 0.5 && Math.hypot(at[0][0] - at[1][0], at[0][1] - at[1][1]) < 5 * (discs[0][2] - discs[0][0]);
  return isRow ? null : 'marked points are';
}

/** What is drawn that nothing said speaks of, as whole sentences. `labels`: those of the drawing; `isTold`: whether its plots are told by what the author typed. */
function unsaid(pieces, labels, isTold) {
  const shapes = [...ofPaths(pieces)];
  const points = pointsIn(shapes, labels);
  // a shaded rectangle without a word in it, or with one that is lost in it, is no box
  const fitsNone = (b) => { const own = labels.filter((x) => isIn(middleOf(x.box), b)); return own.filter((x) => x.kind !== 'number').length < 2 && !own.some((x) => b[2] - b[0] < x.box[2] - x.box[0] + 12 * x.size && b[3] - b[1] < x.box[3] - x.box[1] + 5 * x.size); };
  const isShaded = (s) => { const b = isFilled(s) && !isWhite(s) && rectangleOf(s); return !!b && b[2] - b[0] > SHADED && b[3] - b[1] > SHADED && fitsNone(b); };
  const areas = shapes.some((s) => isBand(s) || (!isTold && isShaded(s)) || isAround(s) || (isFilled(s) && !isWhite(s) && isAroundMany(s, labels)));
  return [areas && 'coloured areas are not told', !isTold && hasBars(shapes, labels) && 'bars are not told', !isTold && points && `${points} not told`].filter(Boolean);
}

/** The boxes of the closed shapes that are seen: with an edge, or filled and not white. */
function closedIn(pieces) {
  if (!closed.has(pieces)) closed.set(pieces, [...ofPaths(pieces)].filter((s) => s.op !== 'n' && !(/^f/i.test(s.op) && isWhite(s)) && (isFilled(s) || s.path.some((o) => o.op === 'h' || o.op === 're'))).slice(0, MOST).map((s) => boxAround(s.path.flatMap((o) => o.points || []).map(([x, y]) => [x, y, x, y]))));
  return closed.get(pieces);
}
const closed = new WeakMap();

/** The text of a drawing that nobody sees: white on white, as letters typed to make room. Where all is white the ground is dark. */
function unseenIn(pieces) {
  const isPaper = (p) => p.ink?.length === 3 && p.ink.every((v) => v > 0.995);
  const texts = pieces.filter((p) => isText(p) && p.text && p.px !== undefined);
  const white = texts.filter(isPaper);
  if (!white.length || white.length === texts.length) return [];
  const grounds = [...pieces.filter((p) => isImage(p) && p.box).map((p) => p.box), ...[...ofPaths(pieces)].filter((s) => isFilled(s) && !(s.colour && isWhite(s))).map((s) => boxAround(s.path.flatMap((o) => o.points || []).map(([x, y]) => [x, y, x, y])))];
  return white.filter((p) => !grounds.some((g) => (p.px + p.px2) / 2 > g[0] && (p.px + p.px2) / 2 < g[2] && p.py + 0.3 * p.size > g[1] && p.py + 0.3 * p.size < g[3]));
}

/** Whether closed lines are drawn around several labels. */
const hasRounds = (pieces, labels) => [...ofPaths(pieces)].some((s) => !/^f/i.test(s.op) && isAroundMany(s, labels));

module.exports = { unsaid, hasRounds, closedIn, unseenIn };
