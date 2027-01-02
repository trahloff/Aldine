import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { changePlan, describePlan, doubledOptions, type PicturePlace, type TextChange } from '../describe';
import { keepOneDescription, ORIGIN } from '../joined';
import { headPlan, sayPlan } from '../questions';

type Plan = { changes: TextChange[] } | { refused: string };
/** Two people at one text, each with an Undo of their own, as the editor binds them (y-codemirror.next y-sync.js). `mayWrite`: of each, whether their tab may keep one description for each picture. */
function together(text: string, mayWrite = [true, true]) {
  const people = [new Y.Doc(), new Y.Doc()].map((doc) => ({ doc, text: doc.getText('t'), undo: new Y.UndoManager(doc.getText('t'), { trackedOrigins: new Set(['me']) }) }));
  const sync = () => { for (const [a, b] of [people, [...people].reverse()]) Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc))); };
  people[0].text.insert(0, text);
  sync();
  let joined = 0;
  for (const { doc } of people) doc.on('afterTransaction', (tr: Y.Transaction) => { if (tr.origin === ORIGIN) joined++; });
  people.forEach((p, who) => keepOneDescription(p.text, () => mayWrite[who]));
  return {
    /** How often either tab took a description out. */
    joined: () => joined,
    textOf: (who: number) => people[who].text.toString(),
    steps: (who: number) => [people[who].undo.undoStack.length, people[who].undo.redoStack.length],
    now: () => { expect(people[1].text.toString()).toBe(people[0].text.toString()); return people[0].text.toString(); },
    write(who: number, plan: (text: string) => Plan, isAlone = false) {
      const { doc, text: shared, undo } = people[who];
      const made = plan(shared.toString());
      undo.stopCapturing();
      if ('changes' in made) {
        doc.transact(() => {
          let moved = 0;
          EditorState.create({ doc: shared.toString() }).changes(made.changes).iterChanges((from, to, _a, _b, insert) => {
            if (to > from) shared.delete(from + moved, to - from);
            if (insert.length) shared.insert(from + moved, insert.toString());
            moved += insert.length - (to - from);
          });
        }, 'me');
      }
      undo.stopCapturing();
      if (!isAlone) sync();
    },
    undo(who: number, isAlone = false) { people[who].undo.undo(); if (!isAlone) sync(); },
    redo(who: number, isAlone = false) { people[who].undo.redo(); if (!isAlone) sync(); },
    sync,
  };
}

const ANN = 0;
const BEN = 1;
/** Every order of `steps` steps: each person saves, takes out, undoes and redoes. */
function everyOrder(text: string, steps: number, plan: (value: string | null) => (text: string) => Plan, values: [string, string], check: (now: string, how: string) => void) {
  const moves = [ANN, BEN].flatMap((who) => ([['saves', (t) => t.write(who, plan(values[who]))], ['saves again', (t) => t.write(who, plan(`${values[who]} too`))], ['takes out', (t) => t.write(who, plan(null))], ['undoes', (t) => t.undo(who)], ['redoes', (t) => t.redo(who)]] as Array<[string, (t: ReturnType<typeof together>) => void]>)
    .map(([name, go]) => ({ name: `${who === ANN ? 'Ann' : 'Ben'} ${name}`, go })));
  for (let n = 0; n < moves.length ** steps; n++) {
    const t = together(text);
    const how: string[] = [];
    for (let k = 0, rest = n; k < steps; k++, rest = Math.floor(rest / moves.length)) {
      const move = moves[rest % moves.length];
      move.go(t);
      how.push(move.name);
      check(t.now(), how.join(', '));
    }
  }
}
const without = (text: string, line: RegExp) => text.split('\n').filter((l) => !line.test(l)).join('\n');

describe('two people answer the same question', () => {
  const body = ['\\documentclass{article}', '\\begin{document}', '$X \\sim P$', '\\begin{tabular}{l}', 'Mill\\\\', '\\end{tabular}', '\\end{document}'];
  const paper = (...lines: string[]) => [body[0], ...lines, ...body.slice(1), ''].join('\n');
  const say = (value: string | null) => (text: string) => sayPlan(text, '\\sim', value);
  const SAY = /^ *%+ !say \\sim {1,2}= (?:is similar to|scales as|was)(?: too)?$/;
  const whole = (line: RegExp, text: string) => (now: string, how: string) => expect(without(now, line), `${how}: ${now}`).toBe(without(text, line));

  it('and Undo leaves the other one’s whole line', () => {
    const t = together(paper());
    t.write(ANN, say('is similar to'));
    t.write(BEN, say('scales as'));
    t.undo(ANN);
    expect(t.now()).toBe(paper('% !say \\sim = scales as'));
    t.undo(BEN);
    expect(t.now()).toBe(paper('% !say \\sim = is similar to'));
    t.redo(BEN);
    expect(t.now()).toBe(paper('% !say \\sim = scales as'));
  });
  it('and the later answer still counts when Undo brings the line from before back', () => {
    const t = together(paper('% !say \\sim = was'));
    t.write(ANN, say('is similar to'));
    t.write(BEN, say('scales as'));
    t.undo(ANN);
    expect(t.now()).toBe(paper('% !say \\sim = was', '% !say \\sim = scales as'));
    t.write(ANN, say('is similar to'));
    expect(t.now()).toBe(paper('% !say \\sim = is similar to'));
  });
  it('at the same moment', () => {
    for (const before of [[], ['% !say \\sim = was']]) for (const first of [ANN, BEN]) {
      const t = together(paper(...before));
      t.write(ANN, say('is similar to'), true);
      t.write(BEN, say('scales as'), true);
      t.sync();
      for (const step of [() => {}, () => t.undo(first), () => t.undo(1 - first), () => t.redo(first), () => t.redo(1 - first)]) { step(); whole(SAY, paper())(t.now(), `${first}`); }
    }
  });
  it('in every order, and each line is whole', () => {
    everyOrder(paper(), 4, say, ['is similar to', 'scales as'], whole(SAY, paper()));
    for (const before of [['% !say \\sim = was'], ['  %% !say \\sim  = was', '% kept', '% !say \\sim = was']]) everyOrder(paper(...before), 3, say, ['is similar to', 'scales as'], whole(SAY, paper(...before)));
  }, 30_000);
  it('in a last line without an end', () => {
    const text = `${paper()}% !say \\sim = was`;
    everyOrder(text, 3, say, ['is similar to', 'scales as'], (now, how) => expect(without(now, SAY).trimEnd(), `${how}: ${now}`).toBe(paper().trimEnd()));
  }, 30_000);
  it('leaves one of several where the last has no end', () => {
    const t = together('A\n% !say \\sim = was\n% !say \\sim = was');
    t.write(ANN, say('scales as'));
    expect(t.now()).toBe('A\n% !say \\sim = scales as');
    t.write(BEN, say(null));
    expect(t.now()).toBe('A');
  });
  it('about a table', () => {
    const place = { line: 4, source: body[3], twin: { nth: 1, of: 1 } };
    const HEAD = /^% !header = (?:first row|none|2 rows)(?: too)?$/;
    for (const text of [paper(), paper().replace('\\begin{tabular}', '% !header = 2 rows\n\\begin{tabular}'), paper().replace('Mill', '% !header = 2 rows\nMill')]) everyOrder(text, 3, (value) => (t) => headPlan(t, place, value), ['first row', 'none'], whole(HEAD, text));
  }, 30_000);
});

describe('two people describe the same picture', () => {
  const describeIt = (place: PicturePlace) => (value: string | null) => (text: string): Plan => {
    const first = value === null ? { refused: 'already' } : describePlan(text, place, value);
    return 'refused' in first ? changePlan(text, place, value ?? '') : first;
  };
  const place = (source: string, kind: PicturePlace['kind'], graphic: string | null = null): PicturePlace => ({ line: 2, source, kind, graphic, nth: 1 });
  it('in the options of a picture', () => {
    for (const source of ['\\includegraphics[width=2cm]{a}', '\\includegraphics[width=2cm, alt={Was 5 \\%}]{a}', '\\includegraphics[alt={Was 5 \\%}, width=2cm]{a}']) {
      const key = /alt=\{(?:Mills|Sails|Was) 5 \\%(?: too)?\}(?:, )?/g;
      const bare = (t: string) => t.replace(key, '').replace(/, \]/g, ']');
      everyOrder(`A\n${source}\nB`, 3, describeIt(place(source, 'includegraphics', 'a')), ['Mills 5 %', 'Sails 5 %'], (now, how) => expect(bare(now), `${how}: ${now}`).toBe('A\n\\includegraphics[width=2cm]{a}\nB'));
    }
  }, 30_000);
  it('in a comment above it', () => {
    const source = '\\drawmill{a}';
    everyOrder(`A\n${source}\nB`, 3, describeIt(place(source, 'other')), ['Mills', 'Sails'], (now, how) => expect(without(now, /^% !alt = (?:Mills|Sails)(?: too)?$/), `${how}: ${now}`).toBe(`A\n${source}\nB`));
  }, 30_000);
  it('of a picture without options: Undo by either leaves the other’s whole argument', () => {
    const source = '\\includegraphics{a}';
    const write = describeIt(place(source, 'includegraphics', 'a'));
    const t = together(`A\n${source}\nB`);
    const with_ = (words: string) => `A\n\\includegraphics[alt={${words}}]{a}\nB`;
    t.write(ANN, write('Mills'));
    t.write(BEN, write('Sails'));
    expect(t.now()).toBe(with_('Sails'));
    t.undo(ANN);
    expect(t.now()).toBe(with_('Sails'));
    t.undo(BEN);
    expect(t.now()).toBe(with_('Mills'));
    t.redo(BEN);
    expect(t.now()).toBe(with_('Sails'));
  });

  const PLAIN = '\\includegraphics{a}';
  const plain = describeIt(place(PLAIN, 'includegraphics', 'a'));
  const said = (words: string) => `A\n\\includegraphics[alt={${words}}]{a}\nB`;
  it('of a picture without options: Redo after the other one has described it leaves one pair of brackets', () => {
    const t = together(`A\n${PLAIN}\nB`);
    t.write(ANN, plain('Mills'));
    t.undo(ANN);
    t.write(BEN, plain('Sails'));
    t.redo(ANN);
    expect(t.now()).toBe(said('Sails'));
    // what was taken out is a step of nobody
    expect([t.steps(ANN), t.steps(BEN)]).toEqual([[1, 0], [1, 0]]);
    t.undo(BEN);
    expect(t.now()).toBe(`A\n${PLAIN}\nB`);
    t.redo(BEN);
    expect(t.now()).toBe(said('Sails'));
  });
  it('of a picture without options at the same moment, also when one of them may not write', () => {
    for (const mayWrite of [[true, true], [true, false], [false, true]]) {
      const t = together(`A\n${PLAIN}\nB`, mayWrite);
      t.write(ANN, plain('Mills'), true);
      t.write(BEN, plain('Sails'), true);
      t.sync();
      t.sync();
      expect([said('Mills'), said('Sails')]).toContain(t.now());
    }
  });
  it('waits until it may write, and looks again when told', () => {
    const text = new Y.Doc().getText('t');
    let mayWrite = false;
    const look = keepOneDescription(text, () => mayWrite);
    const other = new Y.Doc();
    other.getText('t').insert(0, '\\includegraphics[alt={Mills}][alt={Sails}]{a}');
    Y.applyUpdate(text.doc!, Y.encodeStateAsUpdate(other));
    look();
    expect(text.toString()).toContain('Mills');
    mayWrite = true;
    look();
    expect(text.toString()).toBe('\\includegraphics[alt={Sails}]{a}');
  });
  it('takes out nothing where nobody may write, and nothing that is typed here', () => {
    const both = `A\n\\includegraphics[alt={Mills}][alt={Sails}]{a}\nB`;
    const reader = together(`A\n${PLAIN}\nB`, [false, false]);
    reader.write(ANN, plain('Mills'));
    reader.undo(ANN);
    reader.write(BEN, plain('Sails'));
    reader.redo(ANN);
    expect(reader.now()).toBe(both);
    const t = together(said('Sails'));
    t.write(ANN, () => ({ changes: [{ from: 18, to: 18, insert: '[alt={Mills}]' }] }), true);
    expect(t.textOf(ANN)).toBe(both);
  });
  it('and every text either of them sees has one pair of brackets, in any order, online and offline', () => {
    // mulberry32: the same runs every time
    let seed = 265;
    const random = (n: number) => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) % n; };
    const pictures = [
      { source: PLAIN, one: /^\\includegraphics(?:\[alt=\{[^{}[\]]*\}\])?\{a\}$/, plan: plain },
      { source: '\\includegraphics[alt={Was}]{a}', one: /^\\includegraphics(?:\[alt=\{[^{}[\]]*\}\])?\{a\}$/, plan: describeIt(place('\\includegraphics[alt={Was}]{a}', 'includegraphics', 'a')) },
      { source: '\\begin{tikzpicture}', one: /^\\begin\{tikzpicture\}(?:\[alt\/\.try=\{[^{}[\]]*\}\])?$/, plan: describeIt(place('\\begin{tikzpicture}', 'drawing')) },
      { source: '\\includegraphics[width=2cm]{a}', one: /^\\includegraphics\[(?:alt=\{[^{}[\]]*\}, )*width=2cm\]\{a\}$/, plan: describeIt(place('\\includegraphics[width=2cm]{a}', 'includegraphics', 'a')) },
    ];
    let joined = 0;
    for (let run = 0; run < 6000; run++) {
      const { source, one, plan } = pictures[run % 8 < 5 ? 0 : run % 8 - 4];
      const t = together(`A\n${source}\nB`);
      const how: string[] = [];
      const check = (text: string) => {
        const lines = text.split('\n');
        expect([lines.length, lines[0], lines[2], one.test(lines[1])], `${how.join(', ')}: ${text}`).toEqual([3, 'A', 'B', true]);
        expect(doubledOptions(text)).toEqual([]);
      };
      let isApart = false;
      for (let k = 0; k < 9; k++) {
        const who = random(2);
        const move = random(8);
        if (move === 7) { isApart = !isApart; how.push(isApart ? 'offline' : 'online'); } else {
          how.push(`${who === ANN ? 'Ann' : 'Ben'} ${['saves', 'saves', 'takes out', 'undoes', 'undoes', 'redoes', 'redoes'][move]}`);
          if (move < 2) t.write(who, plan(`${who === ANN ? 'Mills' : 'Sails'} ${k}`), true);
          else if (move === 2) t.write(who, plan(null), true);
          else if (move < 5) t.undo(who, true);
          else t.redo(who, true);
        }
        for (const p of [ANN, BEN]) check(t.textOf(p));
        if (isApart) continue;
        t.sync();
        t.sync();
        check(t.now());
      }
      joined += t.joined();
    }
    expect(joined).toBeGreaterThan(400);
  }, 60_000);
});

describe('pairs of brackets that are a description alone', () => {
  const joined = (text: string) => doubledOptions(text).reverse().reduce((t, c) => t.slice(0, c.from) + t.slice(c.to), text);
  it('go but for the last', () => {
    expect(joined('\\includegraphics[alt={a}][alt={b}]{x} \\includegraphics*[alt={}][alt={b}][alt={c, [d]}]{y}')).toBe('\\includegraphics[alt={b}]{x} \\includegraphics*[alt={c, [d]}]{y}');
    expect(joined('\\begin{tikzpicture}[artifact/.try][alt/.try={b}]')).toBe('\\begin{tikzpicture}[alt/.try={b}]');
  });
  it('go beside options of another kind', () => {
    expect(joined('\\includegraphics[alt={a}][width=2cm]{x}')).toBe('\\includegraphics[width=2cm]{x}');
    expect(joined('\\includegraphics[alt={a}][0,0][10,10]{x}')).toBe('\\includegraphics[0,0][10,10]{x}');
  });
  it('stay where LaTeX takes them or does not read them', () => {
    for (const text of ['\\includegraphics[alt={a}]{x}', '\\includegraphics[0,0][10,10]{x}', '\\includegraphics[alt={a}, width=2cm][10,10]{x}', '% \\includegraphics[alt={a}][alt={b}]{x}', '\\verb|\\includegraphics[alt={a}][alt={b}]{x}|', '\\begin{tikzpicture}[alt/.try={a}] [alt/.try={b}]', '\\includegraphics[alt={a}][alt={b}']) expect(joined(text)).toBe(text);
  });
});
