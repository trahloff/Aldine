import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { api, BranchInfo, localUser } from '../api';
import { useToast } from './Toast';
import { useDialogs } from './Dialogs';
import Modal from './Modal';
import { IconBranch, IconMerge, IconTrash } from './Icons';
import { Menu, type MenuAnchor, type MenuEntry } from './Menu';
import { OPEN_BRANCH_MENU } from '../util/usePopover';
import { copySeen } from '../util/agentSeen';
import { askWaitingCommit } from '../util/waitingCommit';

export const BranchIcon = () => <IconBranch size="s" />;

/** The project's own branches (a worktree each, on this server): list,
 *  create, merge into main, delete. `dialog` is the merge-conflict dialog,
 *  for the caller to render outside its menu. `manual`: the project commits
 *  by hand, so edits still waiting are committed under a message the person
 *  gives before a branch or a merge takes them along. `initial`: the branches
 *  the project was loaded with, listed until the list itself is here. */
export function useLocalBranches({ projectId, initial = [], current, onSwitch, onChanged, close, manual = false }: {
  projectId: string;
  initial?: BranchInfo[];
  current: string;
  onSwitch(name: string): void;
  onChanged(): void;
  close(): void;
  manual?: boolean;
}) {
  const [branches, setBranches] = useState<BranchInfo[]>(initial);
  /** A merge into main that stopped on conflicts: the branch and the files. */
  const [conflict, setConflict] = useState<{ from: string; files: string[] } | null>(null);
  const [bringing, setBringing] = useState(false);
  const toast = useToast();
  const dialogs = useDialogs();

  const load = () => api.branches(projectId).then(setBranches).catch(() => {});

  /** The message for the edits waiting on `on`; undefined: none wait; null: cancelled. */
  const waiting = (on: string[], before: string, confirmLabel: string) =>
    (manual ? askWaitingCommit(dialogs, projectId, on, { before, confirmLabel }) : Promise.resolve(undefined));

  /** true: made and switched to; false: the person cancelled; a string: why it failed, for under the field. */
  const create = async (n: string): Promise<boolean | string> => {
    const taken = branchNameProblem(n, branches.map((b) => b.name));
    if (taken) return taken;
    const checkpoint = await waiting([current], 'branching', 'Commit and create branch');
    if (checkpoint === null) return false;
    try {
      await api.createBranch(projectId, n, current, checkpoint ? { message: checkpoint, author: localUser().name } : undefined);
      // Before the switch: the new branch's first open reads this mark.
      copySeen(projectId, current, n);
      close();
      onSwitch(n);
      onChanged();
      toast(`Created branch ${n}`, 'ok');
      return true;
    } catch (err: any) {
      return err?.message ? String(err.message) : 'Could not create the branch';
    }
  };

  const mergeIntoMain = async (from: string) => {
    // Main is everyone's branch, so the merge asks first and says what goes
    // in. It checkpoints the edits waiting on `from` before it merges, so
    // those count as something to merge.
    let count: number | null = null;
    let unsaved = false;
    try {
      const [u, waiting] = await Promise.all([
        api.unmergedCommits(projectId, from),
        api.changes(projectId, from).catch(() => ({ paths: [] as string[] })),
      ]);
      count = u.count;
      unsaved = waiting.paths.length > 0;
    } catch { /* the plain question still stands */ }
    if (count === 0 && !unsaved) {
      toast(`Nothing to merge: main already has everything on ${from}`, 'info');
      return;
    }
    let what = '';
    if (count) {
      const checkpoints = `${count} checkpoint${count === 1 ? '' : 's'} from ${from}`;
      what = unsaved ? `${checkpoints}, and its edits since the last one, go` : `${checkpoints} ${count === 1 ? 'goes' : 'go'}`;
    } else if (unsaved) {
      what = `The edits on ${from} since its last checkpoint go`;
    }
    const body = `${what ? `${what} into main. ` : ''}Everyone working on main sees them.`;
    if (!(await dialogs.confirm({ title: `Merge ${from} into main?`, body, confirmLabel: 'Merge into main' }))) return;
    const checkpoint = await waiting([from, 'main'], 'merging', 'Commit and merge');
    if (checkpoint === null) return;
    try {
      const res = await api.merge(projectId, from, 'main', localUser().name, checkpoint ? { checkpoint } : undefined);
      if (res.ok) {
        toast(`Merged ${from} into main`, 'ok');
        close();
        onSwitch('main');
        onChanged();
      } else if (res.conflicts?.length) {
        close();
        setConflict({ from, files: res.conflicts });
      } else {
        toast(res.message ? `Could not merge ${from} into main: ${res.message}` : `Could not merge ${from} into main`, 'error');
      }
    } catch (err: any) {
      toast(`Could not merge ${from} into main: ${err.message}`, 'error');
    }
  };

  /** Main's changes into the branch, both versions kept where they collide:
   *  the person settles them on the branch, then merges into main cleanly. */
  const bringMainIn = async () => {
    if (!conflict || bringing) return;
    const into = conflict.from;
    const checkpoint = await waiting(['main', into], 'bringing main in', 'Commit and bring main in');
    if (checkpoint === null) return;
    setBringing(true);
    try {
      const res = await api.merge(projectId, 'main', into, localUser().name, { keepConflicts: true, ...(checkpoint ? { checkpoint } : {}) });
      if (!res.ok) {
        toast(res.message ? `Could not bring main into ${into}: ${res.message}` : `Could not bring main into ${into}`, 'error');
        return;
      }
      setConflict(null);
      if (current !== into) onSwitch(into);
      onChanged();
      const marked = res.conflicts?.length ?? 0;
      toast(marked ? `Brought main into ${into}: ${marked === 1 ? '1 file holds' : `${marked} files hold`} both versions` : `Brought main into ${into}`, 'ok');
    } catch (err: any) {
      toast(`Could not bring main into ${into}: ${err.message}`, 'error');
    } finally {
      setBringing(false);
    }
  };

  const dialog = conflict && (
    <Modal onClose={() => setConflict(null)} label={`${conflict.from} and main changed the same lines`} testId="merge-conflict-dialog">
      <h2 style={{ marginBottom: 8 }}>{conflict.from} and main changed the same lines</h2>
      <p className="modal__sub">Nothing was merged. Both branches changed {conflict.files.length === 1 ? 'this file' : 'these files'}:</p>
      <ul className="conflict__list" data-testid="merge-conflict-files">{conflict.files.map((f) => <li key={f}>{f}</li>)}</ul>
      <p style={{ fontSize: 'var(--text-s)', color: 'var(--text-2)', lineHeight: 1.5 }}>
        Bring main into {conflict.from} to settle them there. Each of these files then holds both versions, between lines of
        {' '}<code>&lt;&lt;&lt;&lt;&lt;&lt;&lt;</code> and <code>&gt;&gt;&gt;&gt;&gt;&gt;&gt;</code>. Keep the text you want, delete the rest
        and the marks, then merge {conflict.from} into main again.
      </p>
      <div className="modal__row" style={{ marginTop: 12 }}>
        <button className="btn" onClick={() => setConflict(null)} data-testid="merge-conflict-cancel">Cancel</button>
        <button className="btn btn--primary" onClick={() => void bringMainIn()} aria-disabled={bringing} data-testid="merge-conflict-bring-main">Bring main into {conflict.from}</button>
      </div>
    </Modal>
  );

  const remove = async (n: string) => {
    // Deleting is permanent (git branch -D, no reflog surfaced anywhere), so
    // the question names what goes with the branch.
    let body: string | undefined;
    try {
      const { count, newest } = await api.unmergedCommits(projectId, n);
      if (count > 0) {
        const newestPart = newest ? ` (newest: "${newest}")` : '';
        body = `It has ${count} checkpoint${count === 1 ? '' : 's'} that main does not have${newestPart}. Deleting the branch discards ${count === 1 ? 'it' : 'them'} for good.`;
      }
    } catch { /* the plain question still stands */ }
    if (!(await dialogs.confirm({ title: `Delete branch ${n}?`, body, confirmLabel: 'Delete branch', danger: true }))) return;
    try {
      await api.deleteBranch(projectId, n);
    } catch (err: any) {
      toast(`Could not delete branch: ${err.message}`, 'error');
      return;
    }
    if (current === n) onSwitch('main');
    load();
    onChanged();
  };

  return { branches, load, create, mergeIntoMain, remove, dialog };
}

export function LocalBranchRow({ name, current, onOpen, onMerge, onDelete, readOnly = false }: {
  name: string;
  current: boolean;
  onOpen(): void;
  onMerge(): void;
  onDelete(): void;
  /** A read-only showcase: its branches open, nothing merges or goes. */
  readOnly?: boolean;
}) {
  return (
    <div className="branch-menu__row">
      <button className="menu__item" onClick={onOpen} title={name} data-testid={`branch-${name}`}>
        <span className="branch-menu__check">{current ? '✓' : ''}</span>
        <span className="branch-menu__name">{name}</span>
      </button>
      {name !== 'main' && !readOnly && (
        <>
          <button className="menu__action" data-tip={`Merge ${name} into main`} aria-label={`Merge ${name} into main`} onClick={onMerge} data-testid={`merge-${name}`}><IconMerge size="s" /></button>
          <button className="menu__action" data-tip={`Delete branch ${name}`} aria-label={`Delete branch ${name}`} onClick={onDelete} data-testid={`delete-${name}`}><IconTrash size="s" /></button>
        </>
      )}
    </div>
  );
}

/** Why a new branch cannot have this name before the server is asked, or null. */
export function branchNameProblem(name: string, existing: readonly string[]): string | null {
  if (!name.trim()) return 'Type a name for the branch';
  if (existing.includes(name)) return `There is already a branch named ${name}`;
  return null;
}

/** Only these characters reach git: anything else typed becomes a hyphen. */
const branchChars = (v: string) => v.replace(/[^A-Za-z0-9._/-]/g, '-');

/** "+ New branch from X", then a name field in its place, its error under it. */
/** `blocked` is the sentence that says why this person cannot start one here. */
export function NewBranch({ from, onCreate, blocked }: { from: string; onCreate(name: string): Promise<boolean | string>; blocked?: string }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const errorId = useId();
  /** Escape in the field: focus goes back to the button that replaces it, not to the page. */
  const cancelled = useRef(false);
  const toast = useToast();
  const submit = async () => {
    const n = name.trim();
    if (!n) { setError('Type a name for the branch'); field.current?.focus(); return; }
    const res = await onCreate(n);
    if (res === true) { setName(''); setError(null); setCreating(false); }
    else if (typeof res === 'string') {
      // the popover closed while the name was out: the reason goes to a toast
      if (!field.current?.isConnected) { toast(`Could not create branch ${n}: ${res}`, 'error'); return; }
      setError(res); field.current.focus(); field.current.select();
    }
  };
  if (blocked) {
    return (
      <>
        <button className="menu__item" disabled aria-describedby="new-branch-blocked" data-testid="new-branch">
          <span className="branch-menu__check">+</span>New branch from {from}
        </button>
        <p className="branch-menu__note" id="new-branch-blocked" data-testid="new-branch-blocked">{blocked}</p>
      </>
    );
  }
  if (!creating) {
    return (
      <button className="menu__item" autoFocus={cancelled.current} onClick={() => setCreating(true)} data-testid="new-branch">
        <span className="branch-menu__check">+</span>New branch from {from}
      </button>
    );
  }
  return (
    <div className="menu__field">
      <div className="menu__field-row">
        <input
          ref={field}
          autoFocus
          className="input"
          placeholder="Branch name"
          aria-label={`New branch from ${from}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={name}
          data-testid="new-branch-name"
          onChange={(e) => { setName(branchChars(e.target.value)); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') { e.stopPropagation(); cancelled.current = true; setCreating(false); setError(null); } }}
        />
        <button className="btn btn--small" onClick={submit} data-testid="new-branch-create">Create</button>
      </div>
      {error && <p id={errorId} className="menu__error" role="alert" data-testid="new-branch-error">{error}</p>}
    </div>
  );
}

/** The branch pill of a project that lives only on this server. A linked
 *  project gets RemoteSync instead, which folds the git host in. The menu is
 *  the shared Menu: arrows, Home/End and typeahead; Right arrow reaches a
 *  row's merge and delete. */
export default function BranchMenu({ projectId, initial, current, onSwitch, onChanged, onPublish, readOnly = false, manual = false }: {
  projectId: string;
  /** The project's branches as it was loaded, so the menu has its rows, and focus its first one, however early it opens. */
  initial?: BranchInfo[];
  current: string;
  onSwitch(name: string): void;
  onChanged(): void;
  /** Set when this person may publish the project to a git host. */
  onPublish?: () => void;
  /** A read-only showcase: its branches can be opened, not created, merged or deleted. */
  readOnly?: boolean;
  /** The project commits by hand. */
  manual?: boolean;
}) {
  const pill = useRef<HTMLButtonElement>(null);
  const pillId = useId();
  const menuId = useId();
  const [open, setOpen] = useState<{ focus: 'first' | 'last' | 'menu'; keyboard: boolean; returnTo: HTMLElement | null; anchor: MenuAnchor; phone: boolean } | null>(null);
  /** The new branch's name while it is being typed, and what is wrong with it. */
  const [naming, setNaming] = useState<{ value: string; error: string | null; note?: string | null } | null>(null);
  const shown = useRef(open);
  shown.current = open;
  const toast = useToast();

  /** Closed from outside the menu (a branch made, a merge done): focus goes back where the menu came from. */
  const close = useCallback(() => {
    const o = shown.current;
    if (o && document.activeElement instanceof Element && document.activeElement.closest('.branch-menu')) (o.returnTo ?? pill.current)?.focus({ preventScroll: true });
    setOpen(null);
    setNaming(null);
  }, []);
  const local = useLocalBranches({ projectId, initial, current, onSwitch, onChanged, close, manual });
  useEffect(() => { local.load(); }, [projectId, current]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) local.load(); }, [!!open]); // eslint-disable-line react-hooks/exhaustive-deps

  /** On a phone the pill is not drawn: the menu hangs under the whole toolbar. */
  const show = useCallback((focus: 'first' | 'last' | 'menu', keyboard: boolean, returnTo: HTMLElement | null) => {
    const p = pill.current;
    if (!p) return;
    const drawn = p.getClientRects().length > 0;
    const bar = p.closest('.toolbar')?.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const anchor: MenuAnchor = drawn
      ? { type: 'rect', rect: p.getBoundingClientRect(), placement: 'bottom-start' }
      : { type: 'rect', rect: { left: 8, right: vw - 8, top: bar?.top ?? 0, bottom: bar?.bottom ?? 0 }, placement: 'bottom-start' };
    setNaming(null);
    setOpen({ focus, keyboard, returnTo: returnTo ?? p, anchor, phone: !drawn });
  }, []);

  // Branches… in a phone's … sheet: the sheet hands focus back to its own button as it closes; the menu takes it after that.
  useEffect(() => {
    const on = (e: Event) => {
      if (!pill.current?.closest('.toolbar')) return;
      const from = (e as CustomEvent<HTMLElement | null>).detail;
      window.setTimeout(() => requestAnimationFrame(() => show('first', true, from)), 0);
    };
    window.addEventListener(OPEN_BRANCH_MENU, on);
    return () => window.removeEventListener(OPEN_BRANCH_MENU, on);
  }, [show]);

  const submit = async () => {
    if (!naming) return;
    const n = naming.value.trim();
    const problem = branchNameProblem(n, local.branches.map((b) => b.name));
    if (problem) { setNaming({ value: naming.value, error: problem }); return; }
    const res = await local.create(n);
    if (typeof res !== 'string') return;
    // the menu closed while the name was out (the commit question): the reason goes to a toast
    if (shown.current) setNaming((s) => s && { ...s, error: res });
    else toast(`Could not create branch ${n}: ${res}`, 'error');
  };

  const items: MenuEntry[] = [
    { kind: 'label', label: 'Branches' },
    ...local.branches.map((b): MenuEntry => ({
      id: `branch-${b.name}`,
      label: b.name,
      role: 'radio',
      checked: b.name === current,
      testId: `branch-${b.name}`,
      onSelect: () => onSwitch(b.name),
      actions: b.name !== 'main' && !readOnly ? [
        { id: 'merge', label: `Merge ${b.name} into main`, icon: <IconMerge size="s" />, onSelect: () => void local.mergeIntoMain(b.name), testId: `merge-${b.name}` },
        { id: 'delete', label: `Delete branch ${b.name}`, icon: <IconTrash size="s" />, onSelect: () => void local.remove(b.name), testId: `delete-${b.name}` },
      ] : undefined,
    })),
    ...(!readOnly ? [
      { kind: 'separator' } as const,
      naming
        ? {
          kind: 'field', id: 'new-branch-name', label: `New branch from ${current}`, placeholder: 'Branch name',
          value: naming.value, error: naming.error, note: naming.note, submitLabel: 'Create',
          onChange: (v: string) => {
            const value = branchChars(v);
            // once a character was changed, the note stays and follows the name
            setNaming((s) => ({ value, error: null, note: value && (value !== v || s?.note) ? `Spaces and symbols become hyphens: ${value}` : null }));
          },
          onSubmit: () => void submit(),
          onCancel: () => setNaming(null),
          testId: 'new-branch-name', submitTestId: 'new-branch-create', errorTestId: 'new-branch-error',
        } as const
        : { id: 'new-branch', label: `New branch from ${current}`, keepOpen: true, onSelect: () => setNaming({ value: '', error: null }), testId: 'new-branch' },
    ] : []),
    ...(onPublish ? [
      { kind: 'separator' } as const,
      { id: 'publish', label: 'Publish to a git host…', detail: 'Back up and sync on GitHub, GitLab or Gitea', onSelect: onPublish, testId: 'remote-publish-open' },
    ] : []),
  ];

  return (
    <div className="branch">
      <button
        ref={pill}
        id={pillId}
        type="button"
        className="branch-pill"
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => (open ? close() : show(e.detail === 0 ? 'first' : 'menu', e.detail === 0, null))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          show(e.key === 'ArrowDown' ? 'first' : 'last', true, null);
        }}
        data-testid="branch-menu"
        data-tip="Branches"
        aria-label={`Branch: ${current}`}
      >
        <BranchIcon />
        <span className="branch-pill__name">{current}</span>
      </button>
      {open && (
        <Menu
          items={items}
          anchor={open.anchor}
          label="Branches"
          id={menuId}
          testId="branch-list"
          initialFocus={open.focus}
          instant={open.keyboard}
          returnFocus={open.returnTo}
          trigger={pill.current}
          className={`branch-menu${open.phone ? ' branch-menu--phone' : ''}`}
          onClose={() => { setOpen(null); setNaming(null); }}
        />
      )}
      {local.dialog}
    </div>
  );
}
