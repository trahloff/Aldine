/**
 * The axes of a plot drawn by hand, where nothing the author typed names them:
 * by the places of their numbers alone. Only a column of numbers and a row
 * below it, each at the distances their worth asks for, with nothing outside
 * them but one name, are axes; in all other drawings numbers stay numbers.
 */
const { maxOf, minOf } = require('./lists.js');
const { worth, scalesIn } = require('./plots.js');

const TURN = /^([+−–-]?)(\d*)π(?:\/(\d+))?$/;
/** What a mark is worth, a part of π too; null where that is not known. */
function markOf(x) {
  if (x.kind === 'number') { const value = worth(x); return Number.isFinite(value) ? value : null; }
  const [, sign, times, by] = TURN.exec(x.text) || [];
  return sign === undefined ? null : (/[−–-]/.test(sign) ? -1 : 1) * (times || 1) * Math.PI / (by || 1);
}
const middle = (x, i) => (x.box[i] + x.box[i + 2]) / 2;
/** Whether words stand turned upwards, as beside an axis. */
const isTurned = (x) => { const f = x.pieces[0][0].frame; return !!f && Math.abs(f[0]) < 0.01 && f[1] > 0.5; };
const isShort = (x) => x.text.length < 6 && !/\p{L}{3}/u.test(x.text);

/** The marks that stand in a line from the first to the last, `i` 0 for a row; what stands between two of them in their size is a mark too. */
function linesOf(labels, i) {
  const out = [];
  const ways = i ? [(x) => x.box[2], (x) => x.box[0], (x) => middle(x, 0)] : [(x) => x.box[1]];
  for (const placeOf of ways) {
    const lines = [];
    for (const x of labels.filter((l) => l.mark !== null).sort((a, b) => placeOf(a) - placeOf(b))) {
      const last = lines.at(-1);
      if (last && placeOf(x) - placeOf(last.at(-1)) < (i ? 0.12 : 0.35) * x.size && Math.abs(x.size - last[0].size) < 0.1 * x.size) last.push(x); else lines.push([x]);
    }
    for (const line of lines.filter((l) => l.length > 1)) out.push(line.sort((a, b) => middle(a, i) - middle(b, i)));
  }
  // of the ways to see a column the one that has most of it, but a number below that begins at the same place is none of it
  const fits = new Map(out.map((line) => [line, line.length > 2 && isEven(line, i)]));
  return out.sort((a, b) => fits.get(b) - fits.get(a) || b.length - a.length).filter((line, n) => !out.slice(0, n).some((o) => line.some((x) => o.includes(x))));
}

/** Whether marks stand where their worth, or its power of ten, puts them. */
function isEven(line, i) {
  const at = line.map((x) => middle(x, i));
  const fits = (values) => {
    const [from, to] = [values[0], values.at(-1)];
    return from !== to && values.every((v, n) => Math.abs((v - from) / (to - from) - (at[n] - at[0]) / (at.at(-1) - at[0])) < 0.03 && (!n || (v - values[n - 1]) * (to - from) > 0));
  };
  const values = line.map((x) => x.mark);
  return at.at(-1) - at[0] > 2 * line[0].size && (fits(values) || (values.every((v) => v > 0) && fits(values.map(Math.log))));
}

/** A line of marks in words: from the first to the last where the steps are the same, else each. */
function sayMarks(line, i, between) {
  const all = [...line, ...between].sort((a, b) => middle(a, i) - middle(b, i));
  const steps = line.slice(1).map((x, n) => x.mark - line[n].mark);
  const isSame = !between.length && line.length > 2 && (steps.every((s) => Math.abs(s - steps[0]) < 1e-6 * Math.abs(steps[0])) || line.slice(1).every((x, n) => Math.abs(x.mark / line[n].mark - 10) < 1e-6));
  if (!isSame && all.length > MOST) return '';
  return `numbers ${isSame ? `${all[0].words()} to ${all.at(-1).words()}` : all.map((x) => x.words()).join(', ')}`;
}
/** More marks than these are not told one by one. */
const MOST = 9;

/** Names of the same size at the same distances in a row or a column, as along the groups of a chart: those farthest out, `i` 0 for a row. */
function namesAlong(labels, i) {
  const placeOf = i ? (x) => x.box[2] : (x) => x.box[1];
  const lines = [];
  for (const x of labels.filter((l) => l.kind === 'words' && l.mark === null && !l.role && !l.isNamed && !isTurned(l)).sort((a, b) => placeOf(a) - placeOf(b))) {
    const last = lines.at(-1);
    if (last && placeOf(x) - placeOf(last[0]) < 0.1 * x.size && x.size === last[0].size) last.push(x); else lines.push([x]);
  }
  return lines.filter((line) => {
    line.sort((a, b) => middle(a, i) - middle(b, i));
    const steps = line.slice(1).map((x, n) => middle(x, i) - middle(line[n], i));
    return line.length > 2 && steps.every((d) => Math.abs(d - steps[0]) < 0.05 * steps[0]);
  });
}

/** The entries of a legend: two or more names, each with a small sample of the same width drawn at the same distance before it. `paths`: the boxes of what is drawn. */
function entriesOf(labels, paths) {
  const sampleOf = (x) => {
    const [low, high] = [x.box[1], x.box[1] + 0.7 * x.size];
    const near = paths.filter((s) => s[2] < x.box[0] + 0.5 && s[2] > x.box[0] - 1.6 * x.size && s[2] - s[0] > 0.5 * x.size && s[2] - s[0] < 4.5 * x.size && s[1] > low - 0.6 * x.size && s[3] < high + 0.6 * x.size && (s[1] + s[3]) / 2 > low - 0.2 * x.size && (s[1] + s[3]) / 2 < high + 0.2 * x.size);
    return near.sort((a, b) => a[0] - b[0])[0];
  };
  const entries = labels.filter((x) => x.kind && x.kind !== 'number' && !x.role && !isTurned(x)).map((x) => ({ x, sample: sampleOf(x) })).filter((e) => e.sample);
  const isLike = (a, b) => Math.abs((a.sample[2] - a.sample[0]) - (b.sample[2] - b.sample[0])) < 1 && Math.abs((a.x.box[0] - a.sample[2]) - (b.x.box[0] - b.sample[2])) < 1.5 && a.x.size === b.x.size;
  return entries.length > 1 && entries.every((e) => isLike(e, entries[0])) ? entries.map((e) => e.x) : [];
}

/** The axes of the plot that `labels` are of, as words, or ''. Its labels get a `role`. */
function axesOf(labels) {
  for (const x of labels) x.mark = x.kind && !x.role && !x.isNamed && !isTurned(x) ? markOf(x) : null;
  const all = labels.filter((x) => x.kind && !x.role);
  const [low, high] = [0, 1].map((k) => (x) => x.box[k ? 3 : 1]);
  // what goes upwards has nothing at its left but its name, what goes across nothing below but its own
  const leftOf = (line) => { const edge = maxOf(line.map((x) => x.box[2])); const [from, to] = [minOf(line.map(low)), maxOf(line.map(high))]; return all.filter((x) => !line.includes(x) && middle(x, 0) < edge && low(x) < to && high(x) > from); };
  const below = (line) => { const at = minOf(line.map(low)); return all.filter((x) => !line.includes(x) && high(x) < at + 1); };
  const isNameBeside = (x) => x.kind === 'words' && (isTurned(x) || isShort(x));
  const ofMarks = [0, 1].map((i) => linesOf(labels, i).filter((l) => isEven(l, i)));
  // rows counted downwards are those of a grid
  const columns = [...ofMarks[1].filter((l) => l[0].mark < l.at(-1).mark), ...namesAlong(labels, 1)].filter((l) => { const beside = leftOf(l); return beside.length < 2 && beside.every(isNameBeside); });
  const isUnder = (line, column) => line.every((x) => low(x) < minOf(column.map(low)) + 0.5 * x.size && middle(x, 0) > maxOf(column.map((c) => c.box[2])) - 0.5 * x.size);
  const pairs = columns.flatMap((column) => [...ofMarks[0], ...namesAlong(labels, 0)].filter((row) => below(row).length < 3 && isUnder(row, column) && !row.some((x) => column.includes(x))).map((row) => [column, row]));
  const isOfMarks = (line) => line[0].mark !== null;
  // two numbers in a line may be anything, the steps of a method too, unless a name stands turned beside them
  const isScale = (line) => isOfMarks(line) && (line.length > 2 || leftOf(line).some(isTurned));
  const sure = pairs.filter((pair) => pair.some(isScale) && pair.some((line) => line.length > 2));
  if (sure.length !== 1) return '';
  const [[column, row]] = sure;
  const between = !isOfMarks(row) ? [] : all.filter((x) => x.mark === null && isShort(x) && !isTurned(x) && Math.abs(x.size - row[0].size) < 0.1 * x.size && Math.abs(low(x) - low(row[0])) < 0.35 * x.size && middle(x, 0) > middle(row[0], 0) && middle(x, 0) < middle(row.at(-1), 0));
  const [from, to] = [middle(row[0], 0), middle(row.at(-1), 0)];
  // what says something, |x| < 2, or begins with (a) is a note below the plot
  const isName = (x) => x.kind === 'words' && high(x) > minOf(row.map(low)) - 3 * x.size && !/^\(\p{L}\)|[<>=≤≥:]/u.test(x.text) && (Math.abs(middle(x, 0) - (from + to) / 2) < 0.2 * (to - from) || (isShort(x) && middle(x, 0) > from && middle(x, 0) < to + 3 * x.size));
  const under = below(row);
  const beside = leftOf(column);
  // below names of things it may be what is measured, unless that is named too
  const names = [beside, under.length === 1 && (isOfMarks(row) || beside.length) ? under.filter(isName) : []];
  const say = (line, i) => {
    const own = names[i ? 0 : 1];
    const isDown = i === 1;
    const marks = isOfMarks(line) ? sayMarks(line, i, i ? [] : between) : line.length > MOST_NAMES ? `${line.length} names` : `names ${(isDown ? [...line].reverse() : line).map((x) => x.words()).join(', ')}`;
    for (const x of own) x.role = 'axis';
    if (marks) for (const x of [...line, ...(i ? [] : between)]) x.role = isOfMarks(line) ? 'scale' : `along ${i ? 'y' : 'x'}`;
    return [...own.map((x) => x.words()), marks].filter(Boolean).join(', ');
  };
  const [across, upwards] = [say(row, 0), say(column, 1)];
  return [across && `x axis: ${across}`, upwards && `y axis: ${upwards}`].filter(Boolean).join('; ');
}
/** More names than these are only counted. */
const MOST_NAMES = 20;

/** For each part of a drawing, by its number, its axes in words; `scales` loses the numbers that are told there. */
function axesByPlace(labels, scales, paths) {
  const out = new Map();
  const parts = Map.groupBy(labels, (x) => x.part ?? 0);
  if (labels.length > MOST_LABELS_HERE) return out;
  // the names at the left of the second plot may stand between the two
  for (const [n, own] of parts) if (Number.isInteger(n) && n >= 0) { const words = axesOf(own) || (parts.has(n - 0.5) && axesOf([...parts.get(n - 0.5), ...own])); if (words) out.set(n, words); }
  // one legend may be of all plots
  const legend = out.size && [...parts.keys()].filter((n) => Number.isInteger(n)).every((n) => out.has(n)) ? entriesOf(labels, paths) : [];
  if (legend.length) out.legend = `legend: ${legend.map((x) => x.words()).join(', ')}`;
  // of which plot it is, null where that is not known
  const of = [...new Set(legend.map((x) => x.part))];
  out.legendOf = of.length === 1 && Number.isInteger(of[0]) && of[0] >= 0 ? of[0] : null;
  for (const x of legend) x.role = 'legend';
  if (out.size) scales.splice(0, scales.length, ...scalesIn(labels.filter((x) => !x.role)));
  return out;
}
const MOST_LABELS_HERE = 200;

module.exports = { axesByPlace, entriesOf };
