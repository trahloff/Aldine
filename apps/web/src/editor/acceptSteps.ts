import type * as Y from 'yjs';

/**
 * Accepted suggestions as steps of undo. The server puts an accepted
 * suggestion into the text, so it reaches the editor like someone else's edit
 * and no undo history here holds it. This keeps the order: which came later,
 * the last edit made here or the last Accept. An Accept's turn is taken by
 * asking the server, which gives the text back only while it stands as it was
 * put in; everything else stays the undo history's own. Keeping or undoing a
 * tracked change is such a step too.
 */
export type Direction = 'undo' | 'redo';
type Manager = Pick<Y.UndoManager, 'undoStack' | 'redoStack' | 'redoing' | 'stopCapturing' | 'clear' | 'on'>;

export interface AcceptStep {
  /** `project::branch` it was accepted on. */
  readonly scope: string;
  readonly thread: string;
  readonly suggestion: string;
  /** What was done with it when it is a tracked change; without it, an accepted suggestion. */
  readonly tracked?: 'keep' | 'undo';
  /** Its file by the name it has now. */
  file(): string;
  /** The server's word for taking it back; null when it has none. */
  token: string | null;
  /** `accepting`, `undoing`: the server was asked and has not answered. */
  state: 'accepting' | 'done' | 'undoing' | 'undone' | 'failed';
  /** When it was asked for last, in the order of all steps. */
  at: number;
  /** The key that turns it round again was pressed before the server answered, at this time. */
  pressed: number | null;
  /** The history of the text that was open then. */
  readonly pane: Manager | null;
}

/** What becomes of a key pressed while the server was asked: `turn` the step round now, or `typed`: dropped, as something was typed after it. */
export type Pressed = 'turn' | 'typed' | null;

export function acceptSteps() {
  let clock = 0;
  /** The last edit made here in any file. */
  let edited = 0;
  const when = new WeakMap<object, number>();
  const names = new WeakMap<Manager, () => string>();
  let steps: AcceptStep[] = [];

  const inText = (s: AcceptStep, m: Manager) => s.pane === m || names.get(m)?.() === `${s.scope}::${s.file()}`;
  const top = (stack: readonly object[]) => (stack.length ? when.get(stack[stack.length - 1]) ?? 0 : 0);
  const drop = (gone: (s: AcceptStep) => boolean) => { steps = steps.filter((s) => !gone(s)); };
  const answered = (s: AcceptStep): Pressed => {
    const { pressed } = s;
    s.pressed = null;
    return pressed === null ? null : edited > pressed ? 'typed' : 'turn';
  };

  return {
    /** Follows a text's undo history, from its start. */
    track(m: Manager, name: () => string): void {
      names.set(m, name);
      const onEdit = ({ stackItem, type }: { stackItem: object; type: Direction }) => {
        when.set(stackItem, ++clock);
        if (type !== 'undo' || m.redoing) return;
        edited = clock;
        // a new edit ends what could be done again, as in the history itself
        drop((s) => s.state === 'undone' && inText(s, m));
      };
      m.on('stack-item-added', onEdit);
      m.on('stack-item-updated', onEdit); // typing soon after typing joins the step before
    },
    /** An Accept was asked for. What is typed from here on is a step of its own, after it. */
    begin(s: Pick<AcceptStep, 'scope' | 'thread' | 'suggestion' | 'tracked' | 'file' | 'pane'>): AcceptStep {
      s.pane?.stopCapturing();
      const step: AcceptStep = { ...s, token: null, state: 'accepting', at: ++clock, pressed: null };
      drop((x) => x.scope === s.scope && x.thread === s.thread);
      steps.push(step);
      return step;
    },
    /** The server is asked to take a step back, or to accept it again. */
    ask(s: AcceptStep, state: 'accepting' | 'undoing'): void {
      s.pane?.stopCapturing();
      // one that failed is tried again
      if (!steps.includes(s)) { drop((x) => x.scope === s.scope && x.thread === s.thread); steps.push(s); }
      s.state = state;
      s.at = ++clock;
    },
    accepted(s: AcceptStep, token: string | null, again = false): Pressed {
      s.token = token;
      s.state = 'done';
      if (!again) {
        drop((x) => x.state === 'undone' && x.scope === s.scope);
        s.pane?.clear(false, true);
      }
      return answered(s);
    },
    takenBack(s: AcceptStep): Pressed {
      s.state = 'undone';
      const pressed = answered(s);
      if (edited < s.at) return pressed;
      drop((x) => x === s); // as a new edit does after it
      return pressed && 'typed';
    },
    /** Refused or not answered: it is no step any more, and holds up no other. */
    failed(s: AcceptStep): void {
      s.state = 'failed';
      drop((x) => x === s);
    },
    /**
     * Whose turn it is on `dir` in the text of `m` (null: outside any text): an
     * Accept's, or null for the history itself. While the server is asked about
     * that Accept, a press waits for this answer only and is told by it
     * (`waits`), or it has nothing to do yet (`busy`).
     */
    turn(scope: string, dir: Direction, m: Manager | null): AcceptStep | 'waits' | 'busy' | null {
      const last = m ? top(dir === 'undo' ? m.undoStack : m.redoStack) : 0;
      const s = steps.filter((x) => x.scope === scope && (x.at > edited || (m && inText(x, m))) && x.at > last && x.state !== (dir === 'undo' ? 'undone' : 'done'))
        .reduce<AcceptStep | null>((a, b) => (a && a.at > b.at ? a : b), null);
      if (s?.state !== 'accepting' && s?.state !== 'undoing') return s;
      const turns = s.state === (dir === 'undo' ? 'accepting' : 'undoing');
      if (turns === (s.pressed !== null)) return 'busy';
      s.pressed = turns ? ++clock : null; // the other key takes a waiting press back
      m?.stopCapturing();
      return 'waits';
    },
  };
}

/** This tab's. */
export const accepts = acceptSteps();
