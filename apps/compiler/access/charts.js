/**
 * The plots in a picture that was put in: which of its lines of words are the
 * numbers, the names and the title of an axis and which stand in a legend. Told by
 * where they stand alone, as a plotting program sets them; what is not certain
 * stays a word like others.
 */
const { boxAround, minOf, maxOf } = require('./lists.js');
const { nameOfColour, shapeOfAll } = require('./keys.js');

const isTurned = (l) => Math.abs(l.sin) > 0.999;
const isLevel = (l) => l.cos > 0.999;
const middleOf = (box, i) => (box[i] + box[i + 2]) / 2;

/** At which places numbers stand: whether these grow evenly with the numbers or with their powers, within `slack`. */
function standEvenly(places, values, slack) {
  const fits = (list) => {
    const [a, b] = [0, list.length - 1];
    if (list.some((v) => !Number.isFinite(v)) || list[a] === list[b]) return false;
    const step = (places[b] - places[a]) / (list[b] - list[a]);
    return list.every((v, i) => Math.abs(places[a] + (v - list[a]) * step - places[i]) < slack);
  };
  if (fits(values)) return true;
  return values.every((v) => v > 0) && fits(values.map(Math.log));
}

/** Runs of three numbers or more in one row, or below each other, that stand as at an axis: [{ isAcross, own }]. */
function scalesOf(numbers) {
  const taken = new Set();
  const found = [];
  const ways = [[true, (l) => l.box[1]], [true, (l) => l.box[3]], [false, (l) => l.box[2]], [false, (l) => l.box[0]], [false, (l) => middleOf(l.box, 0)]];
  // R has the numbers of an axis upwards turned as the axis is
  for (const is of [isLevel, isTurned]) for (const [isAcross, placeOf] of ways) {
    const rows = [];
    for (const x of numbers.filter((l) => is(l) && !taken.has(l)).sort((a, b) => placeOf(a) - placeOf(b))) {
      if (rows.length && placeOf(x) - placeOf(rows.at(-1).at(-1)) < 0.12 * x.size && Math.abs(rows.at(-1)[0].size - x.size) < 0.05 * x.size) rows.at(-1).push(x); else rows.push([x]);
    }
    const i = isAcross ? 0 : 1;
    for (const list of rows) {
      list.sort((a, b) => a.box[i] - b.box[i]);
      let from = 0;
      while (from < list.length - 2) {
        let best = 0;
        for (const kind of ['power', 'plain']) {
          for (let to = from + 3; to <= list.length; to++) {
            const own = list.slice(from, to);
            const values = own.map((l) => l.value[kind]);
            const steps = values.slice(1).map((v, k) => Math.sign(v - values[k]));
            const isEven = values.every((v) => v !== undefined) && steps[0] && steps.every((v) => v === steps[0]) && standEvenly(own.map((l) => middleOf(l.box, i)), values, 0.35 * own[0].size);
            if (!isEven) break;
            if (to - from > best) { best = to - from; for (const l of own) l.kind = kind; }
          }
          if (best) break;
        }
        if (best) { const own = list.slice(from, from + best); found.push({ isAcross, own }); for (const l of own) taken.add(l); from += best; } else from++;
      }
    }
  }
  // 0, 100, 200 at the right of an edge begin at one place, and the 0 ends before the others
  for (const { isAcross, own } of found) {
    if (isAcross) continue;
    const { size, kind } = own[0];
    const start = own[0].box[0];
    if (own.some((l) => Math.abs(l.box[0] - start) > 0.12 * size)) continue;
    for (const isLast of [false, true]) {
      const next = numbers.filter((l) => !taken.has(l) && isLevel(l) && Math.abs(l.box[0] - start) < 0.12 * size && Math.abs(l.size - size) < 0.05 * size && l.value[kind] !== undefined).map((l) => (isLast ? [...own, l] : [l, ...own]))
        .find((all) => { const values = all.map((l) => l.value[kind]); const way = Math.sign(values[1] - values[0]); return way && values.every((v, k) => !k || Math.sign(v - values[k - 1]) === way) && all.every((l, k) => !k || l.box[1] > all[k - 1].box[1]) && standEvenly(all.map((l) => middleOf(l.box, 1)), values, 0.35 * size); });
      if (next) { const l = isLast ? next.at(-1) : next[0]; l.kind = kind; taken.add(l); if (isLast) own.push(l); else own.unshift(l); }
    }
  }
  return found;
}

/** Straight edges a picture has: its lines and the sides of its boxes, [{ isAcross, at, from, to }]. */
function edgesOf(shapes) {
  const edges = [];
  for (const { box: [a, b, c, d], path, op } of shapes) {
    const [w, h] = [c - a, d - b];
    if (h < 0.8 && w > 8) edges.push({ isAcross: true, at: (b + d) / 2, from: a, to: c });
    else if (w < 0.8 && h > 8) edges.push({ isAcross: false, at: (a + c) / 2, from: b, to: d });
    else if (Math.min(w, h) > (Math.max(w, h) > 40 ? 3 : 8) && path && isBox(path, [a, b, c, d]) && op !== 'Do') edges.push(...[b, d].map((y) => ({ isAcross: true, at: y, from: a, to: c, isOfBox: true })), ...[a, c].map((x) => ({ isAcross: false, at: x, from: b, to: d, isOfBox: true })));
  }
  return edges;
}

/** Whether a path goes round its box, or along two or three sides of it. */
function isBox(path, box) {
  if (path.length > 9 || path.some((x) => !/^(m|l|h|re)$/.test(x.op))) return false;
  const points = path.flatMap((x) => x.points);
  const isAt = (v, k) => [box[k], box[k + 2]].some((edge) => Math.abs(edge - v) < 0.5);
  const isCorner = ([x, y]) => isAt(x, 0) && isAt(y, 1);
  if (path.length < 7) return points.length > 2 && points.every(isCorner);
  // the frame of a colour bar in Matplotlib has a point in the middle of its short sides
  const isLevelWay = (p, k) => !k || Math.abs(p[0] - points[k - 1][0]) < 0.5 || Math.abs(p[1] - points[k - 1][1]) < 0.5;
  return path.filter((x) => x.op === 'm').length === 1 && points.every((p, k) => (isAt(p[0], 0) || isAt(p[1], 1)) && isLevelWay(p, k)) && points.filter(isCorner).length > 3;
}

/** Whether a path goes round something as a frame does, with round corners too. */
function isRound(path) {
  if (path.some((x) => x.op === 're')) return path.length === 1;
  return path.length > 3 && path.length < 14 && (path.at(-1).op === 'h' || path[0].points[0]?.every((v, k) => Math.abs(v - path.at(-1).points.at(-1)[k]) < 0.5));
}

/** In times the size of its letters: how far a name may stand from what it belongs to, and how far from its middle. */
const REACH = 2.6;
const OFF = 0.7;
/** The lines of one text follow each other closer than two texts do. */
const CLOSE = 1.32;

const isWords = (l) => !!l.said && /\p{L}/u.test(l.text);
/** The ends of a line of words that is turned stand below each other. */
const spanOf = (l, i) => [l.box[i], l.box[i + 2]];

/** The lines in the middle of `from`-`to`, of those `list` that lie on one side of a place: the nearest, with those of the same name; null when there are none, false when that is not certain. */
function nameAt(list, i, from, to, start, way) {
  const j = 1 - i;
  // how far each begins from there
  const gap = (l) => (way > 0 ? l.box[j] - start : start - l.box[j + 2]);
  const isBeside = (l) => spanOf(l, i)[1] > from && spanOf(l, i)[0] < to;
  const near = list.filter((l) => gap(l) > -0.3 * l.size && gap(l) < REACH * l.size && isBeside(l) && !/^\([a-z]\)$/.test(l.text || '')).sort((a, b) => gap(a) - gap(b));
  if (!near.length) return null;
  // of a name whose letters are not all known the middle is somewhere near
  const isMiddle = (l) => Math.abs(middleOf(l.box, i) - (from + to) / 2) < Math.max(OFF * l.size, 0.02 * (to - from)) + (l.said ? 0 : l.size);
  const [first] = near;
  const { size } = first;
  // the lines of one name stand close, and begin at one place or have one middle
  const isWith = (l, o) => Math.abs(middleOf(l.box, i) - middleOf(o.box, i)) < 0.15 * size || [i, i + 2].some((k) => Math.abs(l.box[k] - o.box[k]) < 0.15 * size);
  const own = [first];
  for (const l of list.filter((x) => gap(x) > gap(first) + 0.6 * size && isBeside(x)).sort((a, b) => gap(a) - gap(b))) {
    const step = gap(l) - gap(own.at(-1));
    // the letter of a plot stands below the name of its axis
    if (step > 1.6 * size || /^\([a-z]\)/.test(l.text || '')) break;
    if (Math.abs(l.size - size) > 0.03 * size || !isWith(l, first)) return false;
    own.push(l);
  }
  const widest = own.reduce((a, b) => (spanOf(b, i)[1] - spanOf(b, i)[0] > spanOf(a, i)[1] - spanOf(a, i)[0] ? b : a));
  if (!isMiddle(widest)) return null;
  if (near.some((l) => !own.includes(l) && Math.abs(gap(l) - gap(first)) < 0.6 * size)) return false;
  // read from above, or from the left when it is turned
  own.sort((a, b) => a.n - b.n);
  return Object.assign(own, { isLost: !own.every((l) => l.said) });
}

/** The plots of a picture: [{ box, x, y, right, title, … }], x and y as { scale, name, along }. */
function plotsOf(lines, shapes) {
  const numbers = lines.filter((l) => l.value);
  const edges = edgesOf(shapes);
  const scales = scalesOf(numbers);
  const plots = [];
  const slack = 1;
  const nearest = (list, distance) => { const best = minOf(list.map(distance)); return list.filter((e) => distance(e) < best + slack).sort((a, b) => (b.to - b.from) - (a.to - a.from))[0]; };
  for (const scale of scales) {
    const { own, isAcross } = scale;
    const { size } = own[0];
    const i = isAcross ? 0 : 1;
    const [first, last] = [middleOf(own[0].box, i), middleOf(own.at(-1).box, i)];
    const fits = edges.filter((e) => e.isAcross === isAcross && e.from < first + 0.3 * size && e.to > last - 0.3 * size);
    const [low, high] = [minOf(own.map((l) => l.box[1 - i])), maxOf(own.map((l) => l.box[3 - i]))];
    const behind = (e) => e.at - high;
    const before = (e) => low - e.at;
    const sides = [[behind, false], [before, true]].map(([d, isFar]) => { const list = fits.filter((e) => d(e) > -0.2 * size && d(e) < REACH * size); return list.length && { edge: nearest(list, d), away: minOf(list.map(d)), isFar }; }).filter(Boolean).sort((a, b) => a.away - b.away);
    // between two plots they belong to the nearer one, unless it is hardly nearer
    if (sides.length > 1 && !isAcross && sides[1].away < 2 * Math.max(sides[0].away, 0.2 * size) && !marksAt(shapes, false, sides[0].edge.at, sides[0].edge.from, sides[0].edge.to).length) continue;
    if (sides.length > 1 && !isAcross && sides[1].away < 1.3 * sides[0].away) continue;
    if (sides.length) Object.assign(scale, sides[0]);
    // one more label in their row that is none of them: nobody knows where the axis begins or ends
    if (scale.edge) scale.isWhole = !lines.some((l) => !own.includes(l) && (l.value || !l.said || /\d/.test(l.text)) && spanOf(l, i)[1] > scale.edge.from - 0.5 * size && spanOf(l, i)[0] < scale.edge.to + 0.5 * size
      && l.box[1 - i] < high - 0.15 * size && l.box[3 - i] > low + 0.15 * size);
  }
  const placed = scales.filter((s) => s.edge);
  const loose = (s) => 1.5 * s.own[0].size;
  // the axis below and the one at the left meet in a corner
  for (const x of placed.filter((s) => s.isAcross)) {
    const isAtEnd = (e, y) => Math.min(Math.abs(e.from - x.edge.at), Math.abs(e.to - x.edge.at)) < y;
    const y = placed.find((s) => !s.isAcross && !s.isFar && !s.plot && Math.abs(s.edge.at - x.edge.from) < loose(x) && isAtEnd(s.edge, loose(x)));
    const right = placed.find((s) => !s.isAcross && s.isFar && !s.plot && Math.abs(s.edge.at - x.edge.to) < loose(x) && isAtEnd(s.edge, loose(x)));
    const other = (y || right)?.edge || edges.find((e) => !e.isAcross && Math.abs(e.at - x.edge.from) < slack && isAtEnd(e, slack) && e.to - e.from > 3 * x.own[0].size);
    const plot = { x, y, right, box: [x.edge.from, other ? other.from : x.edge.at, x.edge.to, other ? other.to : x.edge.at] };
    for (const s of [x, y, right]) if (s) s.plot = plot;
    plots.push(plot);
  }
  for (const y of placed.filter((s) => !s.isAcross && !s.plot)) {
    const { edge } = y;
    const other = edges.find((e) => e.isAcross && Math.abs((y.isFar ? e.to : e.from) - edge.at) < slack && Math.min(Math.abs(e.from - edge.from), Math.abs(e.at - edge.from), Math.abs(e.at - edge.to)) < slack && e.to - e.from > 0.5 * y.own[0].size);
    const box = other ? [other.from, edge.from, other.to, edge.to] : [edge.at, edge.from, edge.at, edge.to];
    const known = plots.find((p) => [0, 1, 2, 3].every((k) => Math.abs(p.box[k] - box[k]) < 2 * slack));
    const plot = known || { box };
    if (y.isFar) plot.right = y; else plot.y = y;
    y.plot = plot;
    if (!known) plots.push(plot);
  }
  return plots;
}

/** Marks of an axis: the places along the edge `at` of short lines that touch it. */
function marksAt(shapes, isAcross, at, from, to) {
  const [i, j] = isAcross ? [0, 1] : [1, 0];
  const out = [];
  for (const { box } of shapes) {
    if (box[i + 2] - box[i] > 1.5 || box[j + 2] - box[j] > 12 || box[j + 2] - box[j] < 0.8) continue;
    if (Math.min(Math.abs(box[j] - at), Math.abs(box[j + 2] - at)) < 1 && middleOf(box, i) > from - 1 && middleOf(box, i) < to + 1) out.push(middleOf(box, i));
  }
  return out;
}

/** The names at the marks of an axis without numbers, each a list of lines; null when there are none, or not certain. */
function namesAlong(lines, shapes, isAcross, [x0, y0, x1, y1]) {
  const [i, at, from, to] = isAcross ? [0, y0, x0, x1] : [1, x0, y0, y1];
  const j = 1 - i;
  const marks = marksAt(shapes, isAcross, at, from, to);
  if (marks.length < 2 || marks.length > 200) return null;
  const gap = (l) => at - l.box[j + 2];
  // the end of a slanted name is at its mark
  const placeOf = (l) => (isAcross && !isLevel(l) && !isTurned(l) ? (l.sin > 0 ? l.box[2] - 0.35 * l.size * l.sin : l.box[0] + 0.35 * l.size * -l.sin) : middleOf(l.box, i));
  const near = lines.filter((l) => !l.role && gap(l) > -0.3 * l.size && gap(l) < 6 * l.size && placeOf(l) > from - l.size && placeOf(l) < to + l.size && (isAcross || isLevel(l)));
  const first = near.filter((l) => gap(l) < minOf(near.map(gap)) + 0.6 * l.size || (!isAcross && gap(l) < REACH * l.size));
  if (first.length < 2) return null;
  const names = marks.filter((m, k) => marks.findIndex((o) => Math.abs(o - m) < 0.5) === k).sort((a, b) => a - b).map((m) => {
    const own = first.filter((l) => Math.abs(placeOf(l) - m) < (isAcross ? 0.4 : 0.75) * l.size);
    // the next line of a name follows closer than the name of the axis
    if (isAcross && own.length === 1 && isLevel(own[0])) for (const l of near) if (!own.includes(l) && l.size === own[0].size && Math.abs(placeOf(l) - m) < 0.4 * l.size && gap(l) - gap(own.at(-1)) < CLOSE * l.size) own.push(l);
    return own.sort((a, b) => a.n - b.n);
  });
  const all = new Set(names.flat());
  // a mark without a name, or a name further out in their row, is one that is missing
  const places = marks.filter((m, k) => marks.findIndex((o) => Math.abs(o - m) < 0.5) === k).sort((a, b) => a - b);
  const steps = places.slice(1).map((m, k) => m - places[k]);
  if (maxOf(steps) > 1.1 * minOf(steps) + 0.5) return null;
  if (names.some((own) => !own.length || own.some((l) => !l.said)) || !names.flat().some(isWords) || all.size !== names.flat().length || first.some((l) => !all.has(l))) return null;
  // the same edge, or the same middle
  if (!isAcross && ![(l) => l.box[2], (l) => l.box[0], (l) => middleOf(l.box, 0)].some((of) => maxOf([...all].map(of)) - minOf([...all].map(of)) < 0.2 * [...all][0].size)) return null;
  return isAcross ? names : names.reverse();
}

/** The power of ten the numbers of an axis are to be multiplied with, as its line stands at the end of the axis: a line, null for none, false when that is not certain. */
function factorOf(scale, box, lines) {
  const { own, isAcross } = scale;
  const { size } = own[0];
  const [x0, , x1, y1] = box;
  const near = lines.filter((l) => !l.role && isLevel(l) && /^\s*(?:[-+−×·]\s*)?\d*\.?\d*(?:e[-+−]?\d+|[×·]?\s*10[-−]?\d+)\s*$/i.test(l.text || '') && (isAcross
    ? l.level < own[0].level + 0.2 * size && l.level > own[0].level - 3.5 * size && l.box[2] > x1 - 8 * size && l.box[0] < x1 + 6 * size
    : l.level > y1 - 0.2 * size && l.level < y1 + REACH * size && l.box[0] < x0 + 6 * size && l.box[2] > own[0].box[0] - 3 * size));
  if (!near.length) return null;
  const isTimes = near.length === 1 && /^(?:[×·]?\s*10[-−]?\d+|1e[-+−]?\d+)$/i.test(near[0].text.trim());
  return isTimes ? near[0] : false;
}

/** What each axis and each plot is called: takes the lines of these names. */
function nameThem(plots, lines, shapes) {
  const isFree = (l) => !l.role && !l.value;
  const level = () => lines.filter((l) => isLevel(l) && isFree(l));
  const turned = () => lines.filter((l) => isTurned(l) && isFree(l));
  const take = (own, role, p, scale) => {
    if (own) for (const l of own) l.role = own.isLost ? 'lost' : role; else if (own === false) p.isUnclear = true;
    if (own?.isLost && scale) scale.isLost = true;
    return own?.isLost ? null : own || null;
  };
  for (const p of plots) for (const s of [p.x, p.y, p.right]) if (s) for (const l of s.own) l.role = 'scale';
  for (const p of plots) {
    for (const s of [p.x, p.y, p.right]) {
      if (!s) continue;
      const by = factorOf(s, p.box, lines);
      if (by) { by.role = 'scale'; s.by = by; } else if (by === false) s.isWhole = false;
    }
    if (p.box[3] - p.box[1] < 20 || p.box[2] - p.box[0] < 20) continue;
    for (const key of ['x', 'y']) {
      if (p[key]) continue;
      const names = namesAlong(lines, shapes, key === 'x', p.box);
      if (names) { p[key] = { names, own: names.flat(), isAcross: key === 'x' }; take(names.flat(), 'along', p); }
    }
  }
  // what stands between two plots is the name of the one that is much nearer
  const other = (p, i, way) => plots.filter((o) => o !== p && o.box[1 - i] < p.box[3 - i] + 1 && o.box[3 - i] > p.box[1 - i] - 1 && (way < 0 ? o.box[i + 2] < p.box[i] + 1 : o.box[i] > p.box[i + 2] - 1));
  const own = (list, p, i, start, way) => {
    // an axis upwards without numbers has no name of its own
    const near = other(p, i, way).filter((o) => i || (way < 0 ? o.right : o.y));
    if (!near.length) return list;
    const edge = way < 0 ? maxOf(near.map((o) => o.box[i + 2])) : minOf(near.map((o) => o.box[i]));
    const gaps = (l) => (way < 0 ? [start - l.box[i + 2], l.box[i] - edge] : [l.box[i] - start, edge - l.box[i + 2]]);
    return list.filter((l) => { const [here, there] = gaps(l); return !(there > -0.3 * l.size && there < REACH * l.size && there < 1.3 * here); });
  };
  // above and below all in the lines of a name of more than one
  const end = (s, k, isMost) => (isMost ? maxOf : minOf)(s.own.map((l) => l.box[k]));
  for (const p of plots) {
    const [x0, y0, x1, y1] = p.box;
    if (p.x) p.x.name = take(p.x.isFar ? nameAt(own(level(), p, 1, end(p.x, 3, true), 1), 0, x0, x1, end(p.x, 3, true), 1) : nameAt(own(level(), p, 1, end(p.x, 1), -1), 0, x0, x1, end(p.x, 1), -1), 'x', p, p.x);
    if (p.y && y1 > y0) p.y.name = take(nameAt(own(turned(), p, 0, end(p.y, 0), -1), 1, y0, y1, end(p.y, 0), -1), 'y', p, p.y);
    if (p.right && y1 > y0) p.right.name = take(nameAt(own(turned(), p, 0, end(p.right, 2, true), 1), 1, y0, y1, end(p.right, 2, true), 1), 'right', p, p.right);
  }
}

/** The one line above a plot that begins where the plot does, as ggplot2 sets a title. */
function titleAtLeft(list, x0, y1) {
  const near = list.filter((l) => l.box[1] > y1 - 0.3 * l.size && l.box[1] < y1 + REACH * l.size);
  return near.length === 1 && near[0].said && Math.abs(near[0].box[0] - x0) < 0.4 * near[0].size ? near : null;
}

/** Whether a line above a plot, or the one next to it, has a sample or a second text in it: the names of a legend that stands there. */
function isOfList(own, p, plots, lines, shapes) {
  const { size } = own[0];
  const others = plots.filter((o) => o !== p && (o.box[0] > p.box[2] - 1 || o.box[2] < p.box[0] + 1));
  const isOver = (box) => others.some((o) => middleOf(box, 0) > o.box[0] - 3 * size && middleOf(box, 0) < o.box[2]);
  const near = (y) => own.some((l) => Math.abs(y - middleOf(l.box, 1)) < 2.2 * size);
  const isBesideText = lines.some((l) => !own.includes(l) && isLevel(l) && own.some((o) => Math.abs(l.level - o.level) < 0.5 * size) && !isOver(l.box));
  const holds = (q, o) => q[0] < o[0] + 1 && q[2] > o[2] - 1 && q[1] < o[1] + 1 && q[3] > o[3] - 1;
  const isMiddleIn = (q, o) => [0, 1].every((k) => q[k] < middleOf(o, k) && q[k + 2] > middleOf(o, k));
  // the frame of a legend that stands out over its plot
  if (shapes.some((s) => s.path && isRound(s.path) && isMiddleIn(s.box, own[0].box) && !holds(s.box, p.box) && lines.some((l) => !own.includes(l) && isMiddleIn(s.box, l.box)))) return true;
  // "(a) Rye" is no name in a legend
  if (/^\([a-z]\) ?\S/i.test(own[0].text)) return false;
  return isBesideText || shapes.some(({ box, op }) => op !== 'n' && box[2] - box[0] < 8 * size && box[3] - box[1] < 1.6 * size && box[2] - box[0] > 0.2 * size && near(middleOf(box, 1)) && box[1] > p.box[3] + 0.1 * size && !isOver(box));
}

/** The titles of the plots, once their legends are known. */
function titleThem(plots, lines, shapes) {
  const isFree = (l) => !l.role && !l.value;
  const level = () => lines.filter((l) => isLevel(l) && isFree(l));
  for (const p of plots) {
    const [x0, , x1, y1] = p.box;
    if (y1 - p.box[1] < 20 || p.x?.isFar) continue;
    // what stands between two plots may be the name of the axis above
    const isOfOther = (l) => plots.some((o) => o !== p && o.box[1] > l.box[3] && o.box[0] < l.box[2] && o.box[2] > l.box[0] && o.box[1] - l.box[3] < (o.x ? 2 * REACH : REACH) * l.size && !(o.x && l.role));
    const title = nameAt(level(), 0, x0, x1, y1, 1) || (plots.length === 1 ? titleAtLeft(level(), x0, y1) : null);
    if (title?.isLost) { for (const l of title) l.role = 'lost'; continue; }
    if (title && isOfList(title, p, plots, lines, shapes)) continue;
    // what stands below another line, or beside a second text, is no title of its own
    const isBelow = title && level().some((l) => !title.includes(l) && l.said !== null && l.box[1] > title[0].box[1] && l.box[1] - maxOf(title.map((o) => o.box[3])) < 2 * l.size && l.box[0] < x1 && l.box[2] > x0 && !isOfOther(l));
    if (title && !isBelow && !title.some((l) => isOfOther(l) && !plots.every((o) => o === p || !o.x?.name === false))) { p.title = title; for (const l of title) l.role = 'title'; }
  }
}

/** A sample of a legend: how wide and high it may be, and how far before its words. */
const WIDEST = 5;
const HIGHEST = 1.5;
const FARTHEST_SAMPLE = 2.6;

const hueOf = ([r, g, b]) => { const [most, least] = [maxOf([r, g, b]), minOf([r, g, b])]; const span = most - least; return 60 * (most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4); };
/** Colours at the border between two names have none; a dull red is brown. */
const BORDERS = [14, 44, 165, 195, 255, 310, 345];
function colourOf(rgb) {
  if (!rgb) return null;
  const [most, least] = [maxOf(rgb), minOf(rgb)];
  const span = most - least;
  const name = nameOfColour(rgb);
  if (!name) return null;
  const [r, g, b] = rgb;
  const hue = 60 * (most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4);
  const light = (most + least) / 2;
  const full = span / (1 - Math.abs(2 * light - 1));
  if (light > 0.88) return null;
  if (hue < 42 && light < 0.45 && full < 0.65) return 'brown';
  if (hue > 19 && hue < 37 && light > 0.33) return light > 0.78 ? 'light orange' : 'orange';
  if (hue > 155 && hue < 168 && full > 0.4) return light < 0.22 ? 'dark green' : 'green';
  if (BORDERS.some((h) => Math.abs(h - hue) < (h === 255 ? 12 : 5)) || (name.endsWith('pink') && light < 0.35) || ((hue < 42 || hue > 345) && full < 0.45) || (hue > 42 && hue < 75 && light < 0.45)) return null;
  // dark and light only where nobody would call it otherwise
  return light > 0.22 && light < 0.78 ? name.replace(/^(?:dark|light) /, '') : name;
}

/** How the sample of a legend looks: { words } with what can be said of it, or null when it is no line, mark or swatch. */
function lookOf(shapes) {
  // a mark that is filled with white is an open one
  const isWhite = (s) => !!s.colour && minOf(s.colour) > 0.97 && !/^[sS]$/.test(s.op);
  const own = shapes.some((s) => /^[sS]$/.test(s.op)) ? shapes.filter((s) => !isWhite(s)) : shapes;
  const areas = own.filter((s) => !/^[sS]$/.test(s.op) && s.op !== 'Do');
  // gaps that round ends of a line may fill: nobody knows whether it is dashed
  const gaps = own.flatMap((s) => (s.dashes || []).filter((_, k) => k % 2).map((gap) => gap - s.width));
  const isDoubtful = gaps.some((gap) => gap < 0.2);
  // a stroke as thick as a swatch is one
  const isThick = own.some((s) => /^[sS]$/.test(s.op) && s.width > 4.5);
  const kind = isDoubtful ? null : isThick ? (own.length === 1 ? 'rectangle' : null) : shapeOfAll(own.map((s) => ({ ...s, path: s.path || [] })));
  const isLine = own.some((s) => /^[sS]$/.test(s.op) && s.box[3] - s.box[1] < 0.5 && s.box[2] - s.box[0] > 4);
  if (!isLine && !areas.length && !kind) return null;
  const colours = new Set((areas.length && !isLine ? areas : own).map((s) => colourOf(s.colour)));
  const colour = colours.size === 1 ? [...colours][0] : null;
  // a line that is not said to have a colour, or a square with none, tells nothing
  if (!kind || (!colour && /^(?:open )?(?:line|square|rectangle)$/.test(kind))) return { isLine, hue: null, words: '' };
  return { isLine, hue: colour ? hueOf(own.find((s) => s.colour && colourOf(s.colour)).colour) : null, words: [colour, colour ? kind.replace(/^open (?=square|rectangle)/, '') : kind].filter(Boolean).join(' ') };
}

/** The entries of legends: [{ line, look, box, plot }]: words behind short lines or swatches that stand below each other, or beside each other, the same way, each legend with the number of the plot it stands in, -1 for none; [] where one of them is not certain, as those that are told would be taken for all. */
function legendOf(lines, shapes, edges, plots) {
  const small = shapes.filter((s) => s.box[2] - s.box[0] < 60 && s.box[3] - s.box[1] < 40);
  if (small.length > 20000) return [];
  const wide = shapes.filter((s) => /^[sS]$/.test(s.op) && s.box[2] - s.box[0] >= 40);
  const entries = [];
  const boxes = shapes.filter((s) => s.path && s.box[3] - s.box[1] > 4 && isRound(s.path));
  const holds = (q, o) => q[0] < o[0] + 1 && q[2] > o[2] - 1 && q[1] < o[1] + 1 && q[3] > o[3] - 1;
  // the text of a box is not the name of the line that ends at it
  const isBoxed = (l, sample) => boxes.some(({ box: q }) => holds(q, l.box) && !holds(q, sample));
  // -2 for what stands over the edge of a plot
  const plotOf = (box) => { const n = plots.findIndex((p) => holds(p.box, box)); return n < 0 && plots.some(({ box: q }) => q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1]) ? -2 : n; };
  for (const l of lines) {
    if (l.role || !isLevel(l)) continue;
    const { size, box: [x0] } = l;
    const y = l.level + 0.3 * size;
    const own = small.filter(({ box: [a, b, c, d] }) => c < x0 - 0.05 * size && c > x0 - FARTHEST_SAMPLE * size && a > x0 - (FARTHEST_SAMPLE + WIDEST) * size && c - a < WIDEST * size && d - b < HIGHEST * size && Math.abs((b + d) / 2 - y) < 0.45 * size);
    if (!own.length) continue;
    const box = boxAround(own.map((s) => s.box));
    if (isBoxed(l, box)) continue;
    const look = lookOf(own) || { words: '', isLine: false, isUnknown: true };
    // the mark of an axis before its number or name
    if (edges.some((e) => !e.isAcross && Math.abs(e.at - box[0]) < 0.6 && e.from < y && e.to > y && e.to - e.from > 3 * size)) continue;
    if (lines.some((o) => o !== l && o.box[2] > box[0] && o.box[0] < x0 && o.box[1] < y && o.box[3] > y)) continue;
    // the name of a line at its end, and not a sample of one
    const middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const isAtEnd = wide.some((s) => !own.includes(s) && s.box[2] > box[0] - 1 && s.box[2] < box[2] + 1 && s.box[1] - 1 < middle[1] && s.box[3] + 1 > middle[1]);
    entries.push({ line: l, isAtEnd, plot: plotOf(boxAround([box, l.box])), look, isLine: look.isLine, samples: own, box, at: (box[0] + box[2]) / 2, gap: x0 - (box[0] + box[2]) / 2 });
  }
  // below each other the lines of a legend begin and end at the same place, and marks have the same middle; beside each other they are as far from their words
  const isAlike = (a, b) => {
    const { size } = a.line;
    if (a.plot !== b.plot) return false;
    if (Math.abs(b.line.size - size) > 0.03 * size || a.isLine !== b.isLine && !(a.look.words && b.look.words)) return false;
    if (Math.abs(a.gap - b.gap) > 0.06 * size + 0.3) return false;
    const [wide, other] = [a, b].map((e) => e.box[2] - e.box[0]);
    if (a.isLine && b.isLine && Math.abs(wide - other) > 0.1 * size + 0.3) return false;
    return Math.abs(a.line.box[0] - b.line.box[0]) < 0.1 * size || Math.abs(a.line.level - b.line.level) < 0.1 * size;
  };
  const groups = [];
  for (const e of entries) {
    const near = groups.filter((g) => g.some((o) => isAlike(o, e) && Math.abs(o.line.level - e.line.level) < 6 * e.line.size));
    const all = near.flat().concat(e);
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(all);
  }
  const isLegend = (g) => {
    const wide = g.map((e) => e.box[2] - e.box[0]);
    // the pictures in a scheme are of any size, and nobody can say how they look
    if (maxOf(wide) > 1.5 * minOf(wide) + 1 || g.some((e) => e.look.isUnknown || e.isAtEnd)) return false;
    if (!g.every((e) => e.isLine) && 2 * g.filter((e) => e.look.words).length < g.length) return false;
    // what cannot be read is missing among the others
    if (g.some((e) => !e.line.said || e.plot === -2)) return false;
    if (g.every((e) => e.line.value) && !g.every((e) => e.look.words || e.isLine)) return false;
    if (g.length > 1) return new Set(g.map((e) => e.line.text)).size > 1 && (g.length > 2 || g.every((e) => e.line.value) || g.some((e) => /[\p{L}\d]{2}/u.test(e.line.text)));
    const [{ line: l, box }] = g;
    const [a, b, c, d] = [box[0], l.box[1], l.box[2], l.box[3]];
    return boxes.some(({ box: q }) => q[0] < a && q[2] > c && q[1] < b && q[3] > d && a - q[0] < 1.5 * l.size && q[2] - c < 1.5 * l.size && b - q[1] < 1.5 * l.size && q[3] - d < 1.5 * l.size);
  };
  /** Below each other they stand at even distances, but for names of more than one line. */
  const isEvenDown = (g) => {
    const levels = g.filter((e) => Math.abs(e.line.box[0] - g[0].line.box[0]) < g[0].line.size).map((e) => e.line.level).sort((x, y) => x - y);
    const steps = levels.slice(1).map((v, i) => v - levels[i]);
    return steps.every((v) => v < minOf(steps) * 1.12 + 0.3 || v > minOf(steps) * 1.4);
  };
  const boxOfAll = (g) => boxAround(g.flatMap((e) => [e.box, e.line.box]));
  const isNear = (a, b, by) => a[0] - by < b[2] && b[0] - by < a[2] && a[1] - by < b[3] && b[1] - by < a[3];
  /** Whether a line is what a legend is called: above all of it, from where its samples begin or in the middle, and not where the names begin. */
  const isHead = (l, g, all) => {
    const { size } = g[0].line;
    const isFrom = (x) => Math.abs(l.box[0] - x) < 0.5 * size;
    return !!l.said && l.box[1] > all[3] - 0.1 * size && !g.some((e) => isFrom(e.line.box[0])) && (g.some((e) => e.box[0] === all[0] && isFrom(e.box[0])) || Math.abs(middleOf(l.box, 0) - middleOf(all, 0)) < 0.5 * size);
  };
  /** The words that stand in a legend, or right beside it, and have no sample: its title, a name in two lines, or one whose sample is not known. */
  const isClean = (g) => {
    const own = new Set(g.map((e) => e.line));
    const { size } = g[0].line;
    const all = boxOfAll(g);
    const frame = boxes.filter(({ box: q }) => holds(q, all) && q[3] - q[1] < all[3] - all[1] + 6 * size).sort((x, y) => x.box[3] - x.box[1] - y.box[3] + y.box[1])[0]?.box;
    // what begins where nothing of it does is a title of a plot or the like
    const isInLine = (l) => g.some((e) => Math.abs(l.level - e.line.level) < 0.5 * size || [e.box[0], e.line.box[0]].some((x) => Math.abs(l.box[0] - x) < 0.5 * size) || Math.abs(middleOf(l.box, 0) - middleOf(e.line.box, 0)) < 0.5 * size) || Math.abs(middleOf(l.box, 0) - middleOf(all, 0)) < 0.5 * size;
    const left = lines.filter((l) => !own.has(l) && isLevel(l) && l.role !== 'scale' && ((frame && holds(frame, l.box)) || (isNear(l.box, all, 1.2 * size) && Math.abs(l.size - size) < 0.2 * size && isInLine(l))));
    if (left.length > 1 || (left.length && !isHead(left[0], g, all)) || lines.lost?.some((l) => g.some((e) => Math.abs(l.level - e.line.level) < 0.3 * size))) return false;
    g.head = left[0];
    // one more in their rows or columns that was not taken for one of them
    if (entries.some((e) => !g.includes(e) && !e.isAtEnd && (e.plot < 0 || e.plot === g[0].plot) && g.some((o) => Math.abs(e.line.level - o.line.level) < 0.4 * size || (Math.abs(e.line.box[0] - o.line.box[0]) < 0.15 * size && Math.abs(e.line.level - o.line.level) < 6 * size)))) return false;
    // the next sample stands further from a name than the words of a name from each other
    if (g.some((e) => g.some((o) => o !== e && Math.abs(o.line.level - e.line.level) < 0.3 * size && o.box[0] > e.line.box[0] && o.box[0] - e.line.box[2] < 0.6 * size))) return false;
    // a sample like these in their row or column, whose words were not found behind it
    const known = new Set(entries.flatMap((e) => e.samples));
    return !small.some((s) => !known.has(s) && g.some((e) => {
      const [wide, high] = [0, 1].map((k) => Math.abs((s.box[k + 2] - s.box[k]) - (e.box[k + 2] - e.box[k])));
      if (wide > 0.5 || high > 0.5 || e.box[2] - e.box[0] < 4) return false;
      return (Math.abs(middleOf(s.box, 1) - middleOf(e.box, 1)) < 0.8 * size && isNear(s.box, all, 12 * size)) || (Math.abs(s.box[0] - e.box[0]) < 0.3 && isNear(s.box, all, 3 * size));
    }));
  };
  const some = groups.filter((g) => g.length > 1 || isLegend(g) || (g[0].plot === -2 && !g[0].isAtEnd));
  if (!some.every((g) => isLegend(g) && isEvenDown(g) && isClean(g))) return Object.assign([], { isSeen: some.some((g) => g.length > 1 && g[0].plot !== -2 && g.every((e) => (e.look.words || e.isLine) && !e.isAtEnd) && !g.some((e) => e.line.value)), others: some.map((g) => { const all = boxOfAll(g); return boxes.map((s) => s.box).filter((q) => holds(q, all) && q[3] - q[1] < 2 * (all[3] - all[1])).reduce((x, y) => boxAround([x, y]), all); }) });
  return some.map((g) => {
    // two colours that are nearly one are told by nobody
    const hues = g.map((e) => e.look.hue);
    g.forEach((e, k) => { if (hues[k] !== null && hues.some((h, n) => n !== k && h !== null && h !== hues[k] && Math.min(Math.abs(h - hues[k]), 360 - Math.abs(h - hues[k])) < 24)) e.look.isVague = true; });
    for (const e of g) { e.line.role = 'legend'; if (e.look.isVague) e.look.words = ''; }
    if (g.head) g.head.role = 'legend';
    // in columns, each from above
    g.sort((a, b) => (Math.abs(a.line.box[0] - b.line.box[0]) < a.line.size ? b.line.level - a.line.level : a.line.box[0] - b.line.box[0]));
    return Object.assign(g, { box: boxAround([boxOfAll(g), ...(g.head ? [g.head.box] : [])]), plot: g[0].plot });
  });
}

module.exports = { CLOSE, edgesOf, isBox, isLevel, isTurned, isWords, legendOf, middleOf, nameThem, plotsOf, spanOf, titleThem };
