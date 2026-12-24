import { useCallback, useEffect, useRef, useState } from 'react';
import { api, AutopullState, CHANGE_REQUEST_OPEN, GIT_ACCESS_CODES, NO_CONNECTION, PULL_FIRST, REMOTE_REJECTED, RemoteLink, TOKEN_REJECTED } from '../api';
import { pushSummary, remoteDescriptor, sentence } from '../remotes';
import { useToast } from './Toast';
import { useDialogs } from './Dialogs';
import { useExitGhost } from '../exitGhost';
import { BranchIcon, LocalBranchRow, NewBranch, useLocalBranches } from './BranchMenu';
import { askWaitingCommit } from '../util/waitingCommit';
import { usePopover, useOpenFromEvent } from '../util/usePopover';
import { safeStorage } from '../util/safeStorage';
import RemoteAccess from './RemoteAccess';
import Modal from './Modal';
import Switch from './Switch';

/** The branch pill of a project linked to a git host. The host's branches are
 *  the project's branches: local `main` tracks one of them, and push, pull,
 *  autopush and autopull act on `main` only, so they show only while main is open.
 *  Branches that exist only on this server are listed apart. Ahead/behind
 *  ride on the pill, with Pull or Push beside it only when commits wait.
 *  Switching the tracked branch, starting a host branch (which switches to
 *  it), autopush and autopull are the owner's calls server-side. The provider comes from the link; the server never takes it
 *  from the request for these routes. */
const LATE_POLL_MS = 2000;
// e2e shortens the interval through localStorage; nothing else sets it.
const REMOTE_POLL_MS = Number(safeStorage.get('aldine.remotePollMs')) || 90_000;

export default function RemoteSync({ projectId, link, autopush, autopull, remoteTick, isOwner, current, manual = false, reopenAccess = false, onSwitch, onChanged, onPulled, onAutosyncChange, onOpenSettings, onReopened }: {
  projectId: string;
  link: RemoteLink;
  autopush: boolean;
  autopull: boolean;
  /** Grows when the server says autopull did something. */
  remoteTick: number;
  isOwner: boolean;
  /** The open branch of this project (local). */
  current: string;
  /** The project commits by hand ("Commit changes: Manual"). */
  manual?: boolean;
  /** Open Git access once: a host connect started there came back. */
  reopenAccess?: boolean;
  onSwitch(name: string): void;
  onChanged(): void;
  onPulled(): void;
  onAutosyncChange(): void;
  onOpenSettings?(): void;
  onReopened?(): void;
}) {
  const p = link.provider;
  const d = remoteDescriptor(p);
  const [status, setStatus] = useState<{ ahead: number; behind: number; stale?: boolean } | null>(null);
  /** Why the last status check failed (token refusals aside): shown instead of "Checking…". */
  const [statusError, setStatusError] = useState<{ message: string; code?: string } | null>(null);
  const [autopushPaused, setAutopushPaused] = useState<{ since: string; message: string } | null>(null);
  const [pulls, setPulls] = useState<AutopullState | null>(null);
  /** The server pulls also while nobody has the project open. */
  const [pullsClosed, setPullsClosed] = useState(false);
  const [busy, setBusy] = useState<'' | 'push' | 'pull' | 'reset' | 'branch' | 'combine'>('');
  /** A push the host's hooks refused: its words, and the way out. */
  const [refused, setRefused] = useState<{ error: string; detail: string | null; hook: boolean } | null>(null);
  const [showPush, setShowPush] = useState(false);
  /** What the push dialog sends: edits not yet committed (files) and commits the host lacks (null: unknown). */
  const [pushInfo, setPushInfo] = useState<{ pending: number; ahead: number | null }>({ pending: 1, ahead: null });
  const pushConfirm = useRef<HTMLButtonElement>(null);
  const [message, setMessage] = useState('');
  const [conflicts, setConflicts] = useState<{ files: string[]; keepAs: string | null } | null>(null);
  const [autosyncBusy, setAutosyncBusy] = useState(false);
  const [branchInfo, setBranchInfo] = useState<{ branches: string[]; current: string; default: string } | null>(null);
  const [crTitle, setCrTitle] = useState('');
  const [showCr, setShowCr] = useState(false);
  /** The host's words when it refused the token in use. Reconnect sits beside
   *  the pill until the token is changed in Git access: a status poll that
   *  works says nothing about the token on a host that lets anyone fetch. */
  const [rejected, setRejected] = useState<string | null>(null);
  const [showAccess, setShowAccess] = useState(false);
  const pop = usePopover();
  useOpenFromEvent(pop);
  const toast = useToast();
  const dialogs = useDialogs();
  const leave = useExitGhost();
  const local = useLocalBranches({ projectId, current, onSwitch, onChanged, close: pop.close, manual });

  const onMain = current === 'main';
  const tracked = branchInfo?.current ?? link.remoteBranch;
  const label = onMain ? tracked : current;
  const webUrl = /^https?:\/\//.test(link.cloneUrl) ? link.cloneUrl.replace(/\.git$/, '') : null;

  /** True when the failure was the host refusing the token: the pill then offers Reconnect. */
  const noteRejected = useCallback((err: any) => {
    if (err?.code !== TOKEN_REJECTED) return false;
    setRejected(err.message);
    return true;
  }, []);
  const refresh = useCallback(async () => {
    try {
      const s = await api.projectRemoteStatus(projectId);
      setStatus({ ahead: s.ahead, behind: s.behind, stale: s.stale });
      setAutopushPaused(s.autopushPaused ?? null);
      setPulls(s.autopull ?? null);
      setPullsClosed(s.autopullClosed === true);
      setStatusError(null);
    } catch (err: any) {
      if (noteRejected(err)) return;
      setStatus(null);
      setStatusError({ message: err?.status ? err.message : `Could not check ${d.label}: this browser is offline.`, code: err?.code });
    }
  }, [projectId, noteRejected, d.label]);
  const loadBranches = useCallback(async () => {
    try { setBranchInfo(await api.remoteBranches(projectId)); } catch (err) { noteRejected(err); }
  }, [projectId, noteRejected]);
  /** A failed action: the toast says what happened and carries the next step
   *  when there is one (Reconnect, Pull, Git access, the open request); the
   *  pill then checks the host again, which has often moved on. */
  const failed = (err: any) => {
    const code = err?.code;
    const url = typeof err?.body?.url === 'string' && /^https?:\/\//.test(err.body.url) ? err.body.url as string : null;
    if (noteRejected(err)) toast(err.message, 'error', { label: 'Reconnect', testId: `${p}-reconnect-toast`, key: `${p}-rejected`, onClick: () => setShowAccess(true) });
    else if (code === PULL_FIRST) toast(err.message, 'error', { label: 'Pull', testId: `${p}-pull-first`, onClick: () => pullRef.current() });
    else if (code === NO_CONNECTION || GIT_ACCESS_CODES.includes(code)) toast(err.message, 'error', { label: 'Git access…', testId: `${p}-access-toast`, onClick: () => setShowAccess(true) });
    else if (code === REMOTE_REJECTED) setRefused({ error: err.message, detail: typeof err?.body?.detail === 'string' ? err.body.detail : null, hook: err?.body?.hook === true });
    else if (code === CHANGE_REQUEST_OPEN && url) toast(err.message, 'info', { label: `Open #${err.body.number}`, testId: `${p}-open-existing`, onClick: () => window.open(url, '_blank', 'noopener') });
    else toast(err.message, 'error');
    void refresh();
  };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { refresh(); loadBranches(); }, [refresh, loadBranches]);
  useEffect(() => { if (remoteTick) refresh(); }, [remoteTick, refresh]);
  useEffect(() => {
    if (!reopenAccess) return;
    setShowAccess(true);
    onReopened?.();
  }, [reopenAccess]);
  useEffect(() => { if (pop.open) { refresh(); loadBranches(); local.load(); } }, [pop.open]);

  // Co-authors push from elsewhere: look again while the tab is in view, and
  // the moment it comes back into view. The server fetches at most once per
  // 30 s per project, so every open editor polling costs one fetch.
  useEffect(() => {
    const tick = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(tick, REMOTE_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [refresh]);

  // What is waiting decides the dialog: with every edit already in a
  // checkpoint, a message would name nothing, so there is none.
  const openPush = async () => {
    pop.close();
    setMessage('Update from Aldine');
    setBusy('push');
    const [changes, s] = await Promise.all([
      api.changes(projectId, 'main').catch(() => null),
      api.projectRemoteStatus(projectId).catch(() => null),
    ]);
    if (s) setStatus({ ahead: s.ahead, behind: s.behind, stale: s.stale });
    setPushInfo({ pending: changes ? changes.paths.length : 1, ahead: s ? s.ahead : null });
    setBusy('');
    setShowPush(true);
  };
  const doPush = async (msg: string) => {
    setBusy('push'); setShowPush(false);
    try { await api.remotePush(projectId, msg); toast(`Pushed to ${d.label}`, 'ok'); await refresh(); }
    catch (err: any) { failed(err); }
    setBusy('');
  };
  // Every unpushed commit reaches the host's hooks, so a refused file stays
  // refused after it is deleted; one combined commit no longer holds it.
  const combine = async () => {
    setBusy('combine'); setRefused(null);
    try {
      const r = await api.remoteCombineUnpushed(projectId, message.trim() || undefined);
      const keptNote = r.kept ? { label: `Open ${r.kept}`, testId: 'combine-open-kept', onClick: () => onSwitch(r.kept!) } : undefined;
      if (r.pushed) toast(r.combined > 1 ? `Combined ${r.combined} commits into one and pushed to ${d.label}` : `Pushed to ${d.label}`, 'ok', keptNote);
      else toast(`Nothing left to push: the files match ${d.label}'s`, 'ok', keptNote);
      if (r.forked.length) toast(`${r.forked.join(', ')} ${r.forked.length === 1 ? 'was' : 'were'} started from the old commits. Merging ${r.forked.length === 1 ? 'it' : 'them'} into main brings those commits back, and ${d.label} refuses them again.`, 'info');
      local.load();
      await refresh();
    } catch (err: any) { failed(err); }
    setBusy('');
  };
  const toggleAutopush = async () => {
    if (!isOwner || autosyncBusy) return;
    setAutosyncBusy(true);
    try {
      const r = await api.remoteAutopush(projectId, !autopush);
      toast(r.autopush ? `Autopush on: every autosave is pushed to ${d.label}` : 'Autopush off', 'ok');
      onAutosyncChange();
    } catch (err: any) { toast(err.message, 'error'); }
    setAutosyncBusy(false);
  };
  const toggleAutopull = async () => {
    if (!isOwner || autosyncBusy) return;
    setAutosyncBusy(true);
    try {
      const r = await api.remoteAutopull(projectId, !autopull);
      toast(r.autopull ? `Autopull on: new commits on ${d.label} come in by themselves${pullsClosed ? '' : ' while the project is open'}` : 'Autopull off', 'ok');
      onAutosyncChange();
      await refresh();
    } catch (err: any) { toast(err.message, 'error'); }
    setAutosyncBusy(false);
  };
  /** The message for the edits waiting on main, which every sync below commits first; null: cancelled. */
  const askWaiting = (before: string, confirmLabel: string) =>
    (manual ? askWaitingCommit(dialogs, projectId, ['main'], { before, confirmLabel }) : Promise.resolve(undefined));
  const pull = async () => {
    pop.close();
    const checkpoint = await askWaiting('pulling', 'Commit and pull');
    if (checkpoint === null) return;
    setBusy('pull');
    try {
      const r = await api.remotePull(projectId, checkpoint);
      if (r.conflict) setConflicts({ files: r.conflicts || [], keepAs: r.keepAs ?? null });
      else { toast(`Pulled from ${d.label}`, 'ok'); onPulled(); await refresh(); }
    } catch (err: any) { failed(err); }
    setBusy('');
  };
  // The server saves main as a branch only it has before main takes the
  // host's version, so the one way out keeps both.
  const keepBoth = async () => {
    setBusy('reset');
    try {
      const { kept } = await api.remoteResetToRemote(projectId);
      setConflicts(null);
      if (kept) toast(`Kept both: main has ${d.label}'s version, and everyone's changes not yet on ${d.label} are on ${kept}`, 'ok', { label: 'Open', testId: 'conflict-open-kept', onClick: () => onSwitch(kept) });
      else toast(`Took ${d.label}'s version`, 'ok');
      onPulled();
      local.load();
      await refresh();
    } catch (err: any) { failed(err); }
    setBusy('');
  };
  /** What was typed while the project switched is pushed after it, however long the host takes. */
  const reportLate = async (late: string, from: string) => {
    let state = 'pushing';
    while (state === 'pushing') {
      await new Promise((r) => setTimeout(r, LATE_POLL_MS));
      if (!mounted.current) return;
      try { state = (await api.remoteLatePush(projectId, late)).state; } catch (err: any) { if (err?.status) return; }
    }
    if (!mounted.current) return;
    const open = { label: 'Open', testId: 'switch-open-late', onClick: () => onSwitch(late) };
    if (state === 'pushed') toast(`Pushed the last changes to ${from}`, 'ok');
    else if (state === 'stays') toast(`Pushed the last changes to ${from}. The branch ${late} stays because someone is using it`, 'info', open);
    else toast(`${d.label} did not take the last changes to ${from}. They are on the branch ${late}`, 'info', open);
    local.load();
  };
  // A host branch is always opened through main, the branch that tracks it.
  // Switching repoints main for everyone, so it is asked first.
  const switchTo = async (branch: string) => {
    pop.close();
    if (branch === tracked) { if (!onMain) onSwitch('main'); return; }
    if (!(await dialogs.confirm({ title: `Switch the whole project to ${branch}?`, body: "Everyone's open files will change.", confirmLabel: 'Switch branch' }))) return;
    const checkpoint = await askWaiting('switching branch', 'Commit and switch');
    if (checkpoint === null) return;
    setBusy('branch');
    try {
      const { late } = await api.remoteSwitchBranch(projectId, branch, checkpoint);
      toast(late ? `Switched to ${branch}. The last changes to ${tracked} are still being pushed` : `Switched to ${branch}`, 'ok');
      if (late) void reportLate(late, tracked);
      if (!onMain) onSwitch('main');
      onPulled();
      await loadBranches();
      await refresh();
    } catch (err: any) { failed(err); }
    setBusy('');
  };
  const createOnHost = async (name: string) => {
    pop.close();
    const checkpoint = await askWaiting('starting the branch', 'Commit and create branch');
    if (checkpoint === null) return false;
    setBusy('branch');
    try {
      await api.remoteCreateBranch(projectId, name, checkpoint);
      toast(`Created branch ${name}`, 'ok');
      await loadBranches();
      await refresh();
      return true;
    } catch (err: any) { failed(err); return false; }
    finally { setBusy(''); }
  };
  const openChangeRequest = async () => {
    setShowCr(false);
    const checkpoint = await askWaiting(`opening the ${d.changeRequest}`, `Commit and open the ${d.changeRequest}`);
    if (checkpoint === null) return;
    try {
      const cr = await api.remoteChangeRequest(projectId, crTitle.trim() || undefined, checkpoint);
      toast(`Opened ${d.changeRequest} #${cr.number}`, 'ok');
      if (/^https?:\/\//.test(cr.url)) window.open(cr.url, '_blank', 'noopener');
    } catch (err: any) { failed(err); }
  };

  // Say so once when commits arrive during the session; what was waiting at
  // load time is already on the pill.
  const lastBehind = useRef<number | null>(null);
  const pullRef = useRef(pull);
  pullRef.current = pull;
  const pulledRef = useRef(onPulled);
  pulledRef.current = onPulled;
  useEffect(() => {
    if (!status) return;
    const before = lastBehind.current;
    lastBehind.current = status.behind;
    if (before == null || status.behind <= before) return;
    if (pulls) return; // they come in by themselves, or the pause below says why not
    const n = status.behind - before;
    toast(`${n} new ${n === 1 ? 'commit' : 'commits'} on ${d.label}`, 'info', { label: 'Pull', testId: `${p}-pull-toast`, key: `${p}-behind`, onClick: () => pullRef.current() });
  }, [status, pulls, d.label, p, toast]);

  // Text that changes while nobody types is explained; what came in before
  // this tab opened is not news to it.
  const lastPulled = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!pulls) return;
    const before = lastPulled.current;
    const at = pulls.pulled?.at ?? null;
    lastPulled.current = at;
    if (before === undefined || !at || at === before) return;
    const n = pulls.pulled!.commits;
    toast(`Pulled ${n} new ${n === 1 ? 'commit' : 'commits'} from ${d.label}`, 'info', { testId: `${p}-autopulled-toast`, key: `${p}-autopull` });
    pulledRef.current();
  }, [pulls, d.label, p, toast]);
  // Once per person and occasion, not in every tab and after every reload; the menu keeps saying it.
  const pause = pulls?.paused ?? null;
  useEffect(() => {
    if (!pause || !onMain) return;
    const seen = `aldine.autopullPause.${projectId}`;
    if (safeStorage.get(seen) === pause.id) return;
    safeStorage.set(seen, pause.id);
    const access = pause.code === TOKEN_REJECTED || pause.code === NO_CONNECTION || GIT_ACCESS_CODES.includes(pause.code ?? '');
    if (pause.reason === 'failed') toast(`Autopull paused. ${pause.message}`, 'error', access ? { label: 'Git access…', testId: `${p}-autopull-access-toast`, key: `${p}-autopull`, onClick: () => setShowAccess(true) } : { key: `${p}-autopull` });
    else toast(pause.message, 'info', { label: 'Pull', testId: `${p}-autopull-conflict-toast`, key: `${p}-autopull`, onClick: () => pullRef.current() });
  }, [pause?.id, onMain]);

  const ahead = status?.ahead ?? 0;
  const behind = status?.behind ?? 0;
  const waiting = [
    ahead > 0 && `${ahead} ${ahead === 1 ? 'commit' : 'commits'} to push`,
    behind > 0 && `${behind} to pull`,
  ].filter(Boolean).join(' · ');
  const localOnly = local.branches.filter((b) => b.name !== 'main');
  const noConnection = statusError?.code === NO_CONNECTION;
  const nobody = `Nobody's ${d.label} account can sync this project`;
  const stateText = noConnection ? nobody : statusError ? statusError.message : status?.stale ? `${waiting || 'No commits waiting'} when ${d.label} last answered` : status ? (waiting || 'No commits waiting') : `Checking ${d.label}…`;
  const openAccess = () => { pop.close(); setShowAccess(true); };
  // The host's own word for what autopush cannot do: nobody's account reaches it, or the push it last tried failed.
  const pausedBecause = !autopush ? null : noConnection ? `${nobody}, so nothing is pushed.` : autopushPaused?.message ?? null;

  return (
    <div ref={pop.ref} className="branch" data-testid={`${p}-sync`}>
      <button
        ref={pop.trigger}
        className="branch-pill"
        onClick={() => pop.setOpen(!pop.open)}
        disabled={busy === 'branch'}
        data-testid="branch-menu"
        data-tip={`Branches · synced with ${link.fullName} on ${d.label}`}
        aria-expanded={pop.open}
      >
        <BranchIcon />
        <span className="branch-pill__name">{busy === 'branch' ? '…' : label}</span>
        {onMain && (ahead > 0 || behind > 0) && (
          <span className="branch-pill__counts" data-testid={`${p}-counts`}>
            {ahead > 0 && <span data-tip={`${ahead} local commit(s) to push`}>↑{ahead}</span>}
            {behind > 0 && <span data-tip={`${behind} remote commit(s) to pull`}>↓{behind}</span>}
          </span>
        )}
      </button>
      {rejected && (
        <button className="btn btn--small btn--danger" onClick={() => setShowAccess(true)} data-testid={`${p}-reconnect`} data-tip={rejected}>
          Reconnect
        </button>
      )}
      {!rejected && noConnection && (
        <button className="btn btn--small" onClick={() => setShowAccess(true)} data-testid={`${p}-connect-pill`} data-tip={`${nobody}. ${statusError?.message ?? ''}`.trim()}>
          Connect
        </button>
      )}
      {onMain && behind > 0 && (
        <button className="btn btn--small btn--primary" onClick={pull} disabled={!!busy} data-testid={`${p}-sync-action`} data-tip={`Pull ${behind} new ${behind === 1 ? 'commit' : 'commits'} from ${d.label}`}>
          {busy === 'pull' ? '…' : 'Pull'}
        </button>
      )}
      {onMain && behind === 0 && ahead > 0 && (
        <button className="btn btn--small" onClick={openPush} disabled={!!busy} data-testid={`${p}-sync-action`} data-tip={`Push ${ahead} ${ahead === 1 ? 'commit' : 'commits'} to ${d.label}`}>
          {busy === 'push' ? '…' : 'Push'}
        </button>
      )}

      {pop.open && (
        <div ref={leave} className="menu branch-menu" data-testid="branch-list">
          {webUrl
            ? <a className="branch-menu__repo" href={webUrl} target="_blank" rel="noopener noreferrer" data-testid={`${p}-repo-link`}>{d.icon}<span>{link.fullName}</span><span aria-hidden="true">↗</span></a>
            : <span className="branch-menu__repo">{d.icon}<span>{link.fullName}</span></span>}
          {rejected && <p className="branch-menu__note" style={{ color: 'var(--error)' }} data-testid={`${p}-token-rejected`}>{rejected}</p>}
          {onMain ? (
            <>
              <div className="branch-menu__sync">
                <span className="branch-menu__state" data-testid={`${p}-state`} style={statusError ? { color: 'var(--error)' } : undefined}>{stateText}</span>
                {noConnection ? (
                  <button className="btn btn--small btn--primary" onClick={openAccess} data-testid={`${p}-no-connection-access`} data-tip={statusError?.message}>Git access…</button>
                ) : (
                  <>
                    <button className={`btn btn--small ${behind > 0 ? 'btn--primary' : ''}`} onClick={pull} disabled={!!busy} data-testid={`${p}-pull-btn`} data-tip={`Pull from ${d.label}`}>Pull</button>
                    <button className="btn btn--small" onClick={openPush} disabled={!!busy} data-testid={`${p}-push-btn`} data-tip={`Commit what is waiting and push to ${d.label}`}>Push…</button>
                  </>
                )}
              </div>
              <div className="branch-menu__setting">
                <span id={`${p}-autopush-label`}>Autopush</span>
                <Switch
                  size="s"
                  checked={autopush}
                  onChange={toggleAutopush}
                  disabled={!isOwner || autosyncBusy}
                  labelledBy={`${p}-autopush-label`}
                  describedBy={`${p}-autopush-note`}
                  testId={`${p}-autopush`}
                >
                  {autopush ? 'On' : 'Off'}
                </Switch>
              </div>
              <p className="branch-menu__note" id={`${p}-autopush-note`} data-testid={`${p}-autopush-note`}>
                {isOwner ? `Pushes every autosave to ${d.label} from the server` : 'Only the project owner can change autopush'}
              </p>
              {pausedBecause && (
                <p className="branch-menu__note" style={{ color: 'var(--warn-text)' }} data-testid={`${p}-autopush-paused`}
                  data-tip={autopushPaused ? `Not pushed since ${new Date(autopushPaused.since).toLocaleString()}` : undefined}>
                  <strong>Autopush paused.</strong> {pausedBecause}
                </p>
              )}
              <div className="branch-menu__setting">
                <span id={`${p}-autopull-label`}>Autopull</span>
                <Switch
                  size="s"
                  checked={autopull}
                  onChange={toggleAutopull}
                  disabled={!isOwner || autosyncBusy}
                  labelledBy={`${p}-autopull-label`}
                  describedBy={`${p}-autopull-note`}
                  testId={`${p}-autopull`}
                >
                  {autopull ? 'On' : 'Off'}
                </Switch>
              </div>
              <p className="branch-menu__note" id={`${p}-autopull-note`} data-testid={`${p}-autopull-note`}>
                {isOwner ? `Brings new commits on ${d.label} into everyone's editor${pullsClosed ? ', and less often into the project while nobody has it open' : ' while the project is open'}` : 'Only the project owner can change autopull'}
              </p>
              {autopull && (pause || noConnection) && (
                <p className="branch-menu__note" style={{ color: 'var(--warn-text)' }} data-testid={`${p}-autopull-paused`}
                  data-tip={pause ? `Nothing pulled since ${new Date(pause.since).toLocaleString()}` : undefined}>
                  <strong>Autopull paused.</strong> {pause?.message ?? `${nobody}, so nothing is pulled.`}
                </p>
              )}
            </>
          ) : (
            <p className="branch-menu__note" data-testid={`${p}-local-note`}>{current} exists only on this server. Push and pull work on main.</p>
          )}
          <div className="menu__sep" />
          <div className="menu__label">On {d.label}</div>
          {!isOwner && <p className="branch-menu__note">Only the project owner can switch the tracked branch</p>}
          {(branchInfo?.branches ?? [tracked]).map((b) => (
            <button
              key={b}
              className="menu__item"
              onClick={() => switchTo(b)}
              disabled={!isOwner && b !== tracked}
              data-testid={`${p}-branch-${b}`}
            >
              <span className="branch-menu__check">{onMain && b === tracked ? '✓' : ''}</span>
              <span className="branch-menu__name">{b}</span>
              {b === branchInfo?.default && <span className="menu__hint">default</span>}
            </button>
          ))}
          {localOnly.length > 0 && (
            <>
              <div className="menu__label">Only on this server</div>
              {localOnly.map((b) => (
                <LocalBranchRow
                  key={b.name}
                  name={b.name}
                  current={b.name === current}
                  onOpen={() => { pop.close(); onSwitch(b.name); }}
                  onMerge={() => local.mergeIntoMain(b.name)}
                  onDelete={() => local.remove(b.name)}
                />
              ))}
            </>
          )}
          <div className="menu__sep" />
          <NewBranch
            from={label}
            onCreate={onMain ? createOnHost : local.create}
            blocked={onMain && !isOwner ? `Only the project owner can start a branch on ${d.label}, because it becomes the branch this project tracks for everyone.` : undefined}
          />
          {onMain && branchInfo && tracked !== branchInfo.default && (
            <button className="menu__item" onClick={() => { pop.close(); setCrTitle(`Update ${tracked}`); setShowCr(true); }} data-testid={`${p}-open-pr`}>
              <span className="branch-menu__check" />Open {d.changeRequest}…
            </button>
          )}
          <button className="menu__item" onClick={() => { pop.close(); setShowAccess(true); }} data-testid={`${p}-access`}>
            <span className="branch-menu__check" />Git access…
          </button>
        </div>
      )}

      {showPush && (
        <Modal onClose={() => setShowPush(false)} label={`Push to ${d.label}`} testId="push-dialog" initialFocus={pushInfo.pending > 0 ? 'first' : pushConfirm}>
          <h2 style={{ marginBottom: 8 }}>Push to {d.label}</h2>
          <p className="modal__sub" style={{ marginBottom: 10 }}>{link.fullName} · {tracked}</p>
          {pushInfo.pending > 0 && (
            <input className="input" style={{ width: '100%' }} value={message} data-testid="push-message"
              onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) doPush(message.trim() || 'Update from Aldine'); }} placeholder="Commit message" />
          )}
          <p className="push-dialog__note" data-testid="push-summary">{pushSummary(pushInfo, manual, d.label)}</p>
          {!manual && (
            <p className="push-dialog__note" data-testid="push-commit-mode">
              Every pause in typing is saved as a checkpoint, and each one reaches {d.label} as a commit of its own. For one commit per push, with your message, set Commit changes to Manual in Settings.
              {onOpenSettings && <> <button className="btn btn--ghost btn--small push-dialog__link" onClick={() => { setShowPush(false); onOpenSettings(); }} data-testid="push-open-settings">Open project settings</button></>}
            </p>
          )}
          <div className="modal__row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setShowPush(false)}>Cancel</button>
            <button ref={pushConfirm} className="btn btn--primary" onClick={() => doPush(message.trim() || 'Update from Aldine')} data-testid="push-confirm">{pushInfo.pending > 0 ? 'Commit & push' : 'Push'}</button>
          </div>
        </Modal>
      )}

      {refused && (
        <Modal onClose={() => setRefused(null)} label="Push refused" testId="push-refused-dialog">
          <h2 style={{ marginBottom: 8 }}>{d.label} refused the push</h2>
          {refused.detail
            ? <pre className="push-refused__detail" data-testid="push-refused-detail">{refused.detail}</pre>
            : <p className="modal__sub" data-testid="push-refused-detail">{refused.error}</p>}
          {refused.hook && (
            <>
              <p className="conflict__note">A hook on {d.label} checks each commit not yet on it, so deleting a refused file is not enough: the commit that added it is still on the way. Delete or fix what it names first.</p>
              {isOwner ? (
                <p className="conflict__note" data-testid="push-refused-combine-note">Combine and push then turns everything not yet on {d.label} into one commit of the files as they are now, and pushes it. The files stay as they are. The separate commits, with their history and undo, move to a branch that only this server has.</p>
              ) : (
                <p className="conflict__note" data-testid="push-refused-owner-note">Only the project owner can combine the commits not yet on {d.label} into one, since it changes main's history for everyone.</p>
              )}
            </>
          )}
          <div className="modal__row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setRefused(null)}>Close</button>
            {refused.hook && isOwner && <button className="btn btn--primary" onClick={combine} disabled={busy === 'combine'} data-testid="push-refused-combine">Combine and push</button>}
          </div>
        </Modal>
      )}

      {showCr && (
        <Modal onClose={() => setShowCr(false)} label={`Open ${d.changeRequest}`} testId="pr-dialog">
          <h2 style={{ marginBottom: 8 }}>Open {d.changeRequest}</h2>
          <p className="modal__sub" style={{ marginBottom: 10 }}>{tracked} → {branchInfo?.default}</p>
          <input className="input" style={{ width: '100%' }} value={crTitle} data-testid="pr-title" onChange={(e) => setCrTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) openChangeRequest(); }} placeholder={`${sentence(d.changeRequest)} title`} />
          <div className="modal__row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setShowCr(false)}>Cancel</button>
            <button className="btn btn--primary" onClick={openChangeRequest} data-testid="pr-confirm">Open on {d.label}</button>
          </div>
        </Modal>
      )}

      {showAccess && (
        <RemoteAccess
          projectId={projectId}
          provider={p}
          fullName={link.fullName}
          instance={link.baseUrl}
          isOwner={isOwner}
          rejected={rejected}
          onClose={() => setShowAccess(false)}
          onChanged={() => { setRejected(null); refresh(); loadBranches(); }}
        />
      )}

      {local.dialog}
      {conflicts && (
        <Modal onClose={() => setConflicts(null)} label="Merge conflict" testId="conflict-dialog">
          <h2 style={{ marginBottom: 8 }}>Merge conflict</h2>
          <p className="modal__sub">Everyone's changes not yet on {d.label} and {d.label}'s newer commits change the same lines{conflicts.files.length ? ' in:' : '.'}</p>
          {conflicts.files.length > 0 && <ul className="conflict__list">{conflicts.files.map((f) => <li key={f}>{f}</li>)}</ul>}
          <p className="conflict__note">Nothing has changed yet: main still has everyone's changes not yet on {d.label}.</p>
          {isOwner ? (
            <p className="conflict__note" data-testid="conflict-keep-note">
              Keep both saves them as the branch <strong>{conflicts.keepAs ?? 'my-version'}</strong>, which only this server has, and then main takes {d.label}'s version. Open that branch from the branch menu to copy what you need across.
            </p>
          ) : (
            <p className="conflict__note" data-testid="conflict-owner-note">
              Only the project owner can settle this, by keeping both versions. Until then your edits stay saved on this server, and Pull stops at this conflict again.
            </p>
          )}
          <div className="modal__row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setConflicts(null)}>{isOwner ? 'Cancel' : 'Close'}</button>
            {isOwner && (
              <>
                <button className="btn btn--primary" onClick={keepBoth} disabled={busy === 'reset'} data-testid="conflict-keep-both">Keep both</button>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

