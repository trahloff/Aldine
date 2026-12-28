import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { acceptSteps, type AcceptStep } from '../acceptSteps';

/** A tab with open texts; `press` is an undo or redo key in one of them, with a server that answers at once. */
function tab(...files: string[]) {
  const steps = acceptSteps();
  const texts = Object.fromEntries(files.map((f) => {
    const text = new Y.Doc().getText('content');
    text.insert(0, `${f}:`);
    const history = new Y.UndoManager(text, { captureTimeout: 60_000 });
    steps.track(history, () => `p::main::${f}`);
    return [f, { text, history }];
  }));
  const log: string[] = [];
  const type = (f: string, s: string) => { texts[f].text.insert(texts[f].text.length, s); };
  const begin = (thread: string, file: string, pane: string | null) =>
    steps.begin({ scope: 'p::main', thread, suggestion: 's', file: () => file, pane: pane ? texts[pane].history : null });
  const accept = (thread: string, file: string, pane: string | null) => { const s = begin(thread, file, pane); steps.accepted(s, 't'); return s; };
  const press = (dir: 'undo' | 'redo', f: string | null, answer: (s: AcceptStep) => void = (s) => { if (dir === 'undo') steps.takenBack(s); else steps.accepted(s, 't2', true); }) => {
    const s = steps.turn('p::main', dir, f ? texts[f].history : null);
    if (s === 'waits' || s === 'busy') { log.push(s); return; }
    if (s) { log.push(`${dir} ${s.thread}`); steps.ask(s, dir === 'undo' ? 'undoing' : 'accepting'); answer(s); } else if (f) texts[f].history[dir]();
  };
  const read = (f: string) => texts[f].text.toString().slice(f.length + 1);
  return { steps, type, begin, accept, press, read, log };
}

describe('accepted suggestions among the steps of undo', () => {
  it('takes back the Accept first, then what was typed before it', () => {
    const t = tab('a');
    t.type('a', 'one');
    t.accept('X', 'a', 'a');
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X'], 'one']);
    t.press('undo', 'a');
    expect(t.read('a')).toBe('');
    t.press('redo', 'a');
    t.press('redo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X', 'redo X'], 'one']);
    t.press('undo', 'a');
    expect(t.log).toEqual(['undo X', 'redo X', 'undo X']);
  });

  it('keeps what is typed after an Accept apart, and undoes that first', () => {
    const t = tab('a');
    t.type('a', 'one');
    t.accept('X', 'a', 'a');
    t.type('a', ' two');
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([[], 'one']);
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X'], 'one']);
  });

  it('goes through two Accepts from the last', () => {
    const t = tab('a');
    t.accept('X', 'a', 'a');
    t.accept('Y', 'a', 'a');
    for (const d of ['undo', 'undo', 'redo', 'redo'] as const) t.press(d, 'a');
    expect(t.log).toEqual(['undo Y', 'undo X', 'redo X', 'redo Y']);
  });

  it('has nothing to do again after a new edit', () => {
    const t = tab('a');
    t.accept('X', 'a', 'a');
    t.press('undo', 'a');
    t.type('a', 'new');
    t.press('redo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X'], 'new']);
  });

  it('reaches a suggestion in another file from where it was accepted, from that file, and from anywhere while it is the last step', () => {
    for (const from of ['open', 'other', 'third', null]) {
      const t = tab('open', 'other', 'third');
      t.type('open', 'one');
      t.accept('X', 'other', 'open');
      t.press('undo', from);
      expect([from, t.log, t.read('open')]).toEqual([from, ['undo X'], 'one']);
    }
  });

  it('leaves a text alone that has nothing to do with it, once something else was typed', () => {
    const t = tab('open', 'other', 'third');
    t.type('third', 'one');
    t.accept('X', 'other', 'open');
    t.type('open', 'two');
    t.press('undo', 'third');
    expect([t.log, t.read('third')]).toEqual([[], '']);
    t.press('undo', null);
    expect(t.log).toEqual([]);
    t.press('undo', 'other');
    expect(t.log).toEqual(['undo X']);
  });

  it('a press while an Accept is on its way is for that Accept, and a second one for nothing', () => {
    const t = tab('a');
    t.type('a', 'one');
    const s = t.begin('X', 'a', 'a');
    t.press('undo', 'a');
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([['waits', 'busy'], 'one']);
    expect([t.steps.accepted(s, 't'), t.read('a')]).toEqual(['turn', 'one']);
    t.steps.ask(s, 'undoing');
    t.press('undo', 'a');
    expect([t.steps.takenBack(s), t.log.at(-1), t.read('a')]).toEqual([null, 'busy', 'one']);
  });

  it('a waiting press comes to nothing once something is typed after it, also right after other typing', () => {
    for (const first of ['', 'two']) {
      const t = tab('a');
      t.type('a', 'one');
      const s = t.begin('X', 'a', 'a');
      t.press('undo', 'a');
      if (first) t.type('a', first);
      t.type('a', 'three');
      expect([t.steps.accepted(s, 't'), t.read('a')]).toEqual(['typed', `one${first}three`]);
    }
  });

  it('typing that joins the step before a waiting press counts too', () => {
    const t = tab('a', 'b');
    t.type('b', 'one');
    const s = t.begin('X', 'a', 'a');
    t.press('undo', 'a');
    t.type('b', ' more');
    expect(t.steps.accepted(s, 't')).toBe('typed');
  });

  it('what is typed while an Accept is on its way is undone first, without waiting', () => {
    const t = tab('a');
    t.type('a', 'one');
    const s = t.begin('X', 'a', 'a');
    t.type('a', ' two');
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([[], 'one']);
    t.steps.accepted(s, 't');
    t.press('undo', 'a');
    expect(t.log).toEqual(['undo X']);
  });

  it('typed while it is taken back: nothing is left to do again, and undo goes to the typing', () => {
    const t = tab('a');
    t.accept('X', 'a', 'a');
    t.press('undo', 'a', (s) => { t.type('a', 'new'); t.press('redo', 'a'); expect(t.steps.takenBack(s)).toBe('typed'); });
    t.press('redo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X', 'waits'], 'new']);
    t.press('undo', 'a');
    expect(t.read('a')).toBe('');
  });

  it('the other key takes a waiting press back', () => {
    const t = tab('a');
    const s = t.begin('X', 'a', 'a');
    t.press('undo', 'a');
    t.press('redo', 'a');
    expect([t.log, t.steps.accepted(s, 't')]).toEqual([['waits', 'waits'], null]);
  });

  it('an Accept that failed or was never answered holds up nothing', () => {
    const t = tab('a');
    t.type('a', 'one');
    const s = t.begin('X', 'a', 'a');
    t.press('undo', 'a');
    t.steps.failed(s);
    expect(t.read('a')).toBe('one');
    t.press('undo', 'a');
    expect([t.log, t.read('a')]).toEqual([['waits'], '']);
  });

  it('is a step again when a second try takes it back', () => {
    const t = tab('a');
    t.type('a', 'one');
    const s = t.accept('X', 'a', 'a');
    t.press('undo', 'a', (x) => t.steps.failed(x));
    t.steps.ask(s, 'undoing');
    t.steps.takenBack(s);
    t.press('redo', 'a');
    expect([t.log, t.read('a')]).toEqual([['undo X', 'redo X'], 'one']);
    t.press('undo', 'a');
    t.press('undo', 'a');
    expect([t.log.at(-1), t.read('a')]).toEqual(['undo X', '']);
  });

  it('is of one branch only', () => {
    const t = tab('a');
    t.accept('X', 'a', 'a');
    expect(t.steps.turn('p::other', 'undo', null)).toBe(null);
  });
});
