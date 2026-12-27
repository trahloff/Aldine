import type * as Y from 'yjs';

/**
 * Accepted suggestions as steps of undo. The server puts an accepted
 * suggestion into the text, so it reaches the editor like someone else's edit
 * and no undo history here holds it. This keeps the order: which came later,
 * the last edit made here or the last Accept. An Accept's turn is taken by
 * asking the server, which gives the text back only while it stands as it was
 * put in; everything else stays the undo history's own.
 */
export type Direction = 'undo' | 'redo';
type Manager = Pick<Y.UndoManager, 'undoStack' | 'redoStack' | 'redoing' | 'stopCapturing' | 'clear' | 'on'>;

export interface AcceptStep {
  /** `project::branch` it was accepted on. */
  readonly scope: string;
  readonly thread: string;
  readonly suggestion: string;
  /** Its file by the name it has now. */
  file(): string;
  /** The server's word for taking it back; null when it has none. */
  token: string | null;
  state: 'busy' | 'done' | 'undone';
  /** When it was accepted or taken back last, in the order of all steps. */
  at: number;
  /** The history of the text that was open then. */
  readonly pane: Manager | null;
}

export function acceptSteps() {
  let clock = 0;
  /** The last edit made here in any file. */
  let edited = 0;
  const when = new WeakMap<object, number>();
  const names = new WeakMap<Manager, () => string>();
  let steps: AcceptStep[] = [];
  let waiting: Array<() => void> = [];

  const inText = (s: AcceptStep, m: Manager) => s.pane === m || names.get(m)?.() === `${s.scope}::${s.file()}`;
  const top = (stack: readonly object[]) => (stack.length ? when.get(stack[stack.length - 1]) ?? 0 : 0);
  const drop = (gone: (s: AcceptStep) => boolean) => { steps = steps.filter((s) => !gone(s)); };
  const settled = (go: boolean) => {
    const presses = waiting;
    waiting = [];
    // one that waits again puts itself back; after a refusal the person reads why first
    if (go) for (const press of presses) press();
  };

  return {
    /** Follows a text's undo history, from its start. */
    track(m: Manager, name: () => string): void {
      names.set(m, name);
      m.on('stack-item-added', ({ stackItem, type }: { stackItem: object; type: Direction }) => {
        when.set(stackItem, ++clock);
        if (type !== 'undo' || m.redoing) return;
        edited = clock;
        // a new edit ends what could be done again, as in the history itself
        drop((s) => s.state === 'undone' && inText(s, m));
      });
    },
    /** An Accept was asked for. What is typed from here on is a step of its own, after it. */
    begin(s: Pick<AcceptStep, 'scope' | 'thread' | 'suggestion' | 'file' | 'pane'>): AcceptStep {
      s.pane?.stopCapturing();
      const step: AcceptStep = { ...s, token: null, state: 'busy', at: ++clock };
      drop((x) => x.scope === s.scope && x.thread === s.thread);
      steps.push(step);
      return step;
    },
    /** The server is asked to take a step back, or to accept it again. */
    busy(s: AcceptStep): void { s.state = 'busy'; },
    accepted(s: AcceptStep, token: string | null, again = false): void {
      s.token = token;
      s.state = 'done';
      if (again) s.at = ++clock;
      else {
        drop((x) => x.state === 'undone' && x.scope === s.scope);
        s.pane?.clear(false, true);
      }
      settled(true);
    },
    takenBack(s: AcceptStep): void {
      s.state = 'undone';
      s.at = ++clock;
      settled(true);
    },
    /** Nothing was changed. `retry`: the step stays as it was, for another try. */
    failed(s: AcceptStep, retry?: 'done' | 'undone'): void {
      if (retry) s.state = retry;
      else drop((x) => x === s);
      settled(false);
    },
    /**
     * Whose turn it is on `dir` in the text of `m` (null: outside any text): an
     * Accept's, or null for the history itself. 'wait': the server is still at
     * an earlier one, and `press` comes again after it.
     */
    turn(scope: string, dir: Direction, m: Manager | null, press: () => void): AcceptStep | 'wait' | null {
      const mine = steps.filter((s) => s.scope === scope && (s.at > edited || (m && inText(s, m))));
      if (mine.some((s) => s.state === 'busy')) { waiting.push(press); return 'wait'; }
      const last = m ? top(dir === 'undo' ? m.undoStack : m.redoStack) : 0;
      return mine.filter((s) => s.state === (dir === 'undo' ? 'done' : 'undone') && s.at > last)
        .reduce<AcceptStep | null>((a, b) => (a && a.at > b.at ? a : b), null);
    },
  };
}

/** This tab's. */
export const accepts = acceptSteps();
