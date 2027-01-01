import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { changePlan, describePlan, type PicturePlace, type TextChange } from '../describe';
import { headPlan, sayPlan } from '../questions';

type Plan = { changes: TextChange[] } | { refused: string };
/** Two people at one text, each with an Undo of their own, as the editor binds them (y-codemirror.next y-sync.js). */
function together(text: string) {
  const people = [new Y.Doc(), new Y.Doc()].map((doc) => ({ doc, text: doc.getText('t'), undo: new Y.UndoManager(doc.getText('t'), { trackedOrigins: new Set(['me']) }) }));
  const sync = () => { for (const [a, b] of [people, [...people].reverse()]) Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc))); };
  people[0].text.insert(0, text);
  sync();
  return {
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
    undo(who: number) { people[who].undo.undo(); sync(); },
    redo(who: number) { people[who].undo.redo(); sync(); },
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
});
