/** The line in which work waits that a server does one at a time (ratelimit.ts): its order, who is let ahead, and that a place given up is gone. */
import { eq } from './assert.mjs';
import { Line } from '../src/ratelimit.ts';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const line = new Line(5);
const ran = [];
/** A place that runs until its `end()`. */
function place(name, ready = () => true) {
  const p = { ready, run: () => new Promise((r) => { ran.push(name); p.end = r; }) };
  line.join(p);
  return p;
}

const a = place('a');
eq([ran, line.busy], [['a'], true], 'nobody in front: it starts at once');
const b = place('b');
const c = place('c');
let free = false;
const d = place('d', () => free);
const e = place('e');
eq(line.leave(c), true, 'one that waits can leave');
eq([line.leave(c), line.leave(a)], [false, false], 'once, and not after it began');
a.end(); await tick();
eq(ran, ['a', 'b'], 'the next in order');
b.end(); await tick();
eq(ran, ['a', 'b', 'e'], 'one held back lets the next go ahead');
const f = place('f');
free = true;
e.end(); await tick();
eq(ran, ['a', 'b', 'e', 'd'], 'and keeps its place in front of those who came later');
d.end(); await tick();
f.end(); await tick();
eq([ran.at(-1), line.busy], ['f', false], 'the line runs empty');

free = false;
const g = place('g', () => free);
eq([line.busy, ran.includes('g')], [false, false], 'held back with nothing else to do');
free = true;
await tick(50);
eq(ran.at(-1), 'g', 'it is asked again by itself');
const gone = place('gone', () => { line.leave(gone); return false; });
const last = place('last');
g.end(); await tick();
eq([ran.at(-1), line.leave(gone)], ['last', false], 'one that gives up its place when its turn comes holds up nobody');
last.end(); await tick();
eq(line.busy, false, 'and nothing is left');
console.log('line: ok');
