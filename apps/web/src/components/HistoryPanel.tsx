import { useEffect, useMemo, useRef, useState } from 'react';
import { api, LogEntry, localUser, type GitTag, type LeftPlace } from '../api';
import { useToast, useToastDismiss } from './Toast';
import { useDialogs } from './Dialogs';
import { clockTime, dateTime, sameDay } from '../util/dates';
import { filesSummary, historyRows, peopleSummary, tagsByCommit, type CommitView, type HistoryRow, isAgentCommit } from '../util/history';
import { askWaitingCommit } from '../util/waitingCommit';
import DiffView from './DiffView';
import ChangesPdfDialog from './ChangesPdfDialog';
import Modal from './Modal';
import LoadError from './LoadError';
import RevertLeftDialog from './RevertLeftDialog';
import { leftOf, revertLeft, type RevertLeft } from '../util/revertLeft';
import { IconBookmark, IconChevronRight, IconPlus, IconTag } from './Icons';
import Panel from './Panel';

/** Entries per "Show older". */
const PAGE = 50;
/** A reload keeps what is on screen, up to this many entries. */
const RELOAD_MAX = 200;
/** The repository's own committer name: an autosave has no person behind it. */
const NO_PERSON = 'Aldine';
import { agentName } from '../util/agentReview';

/** The commit's author as History names it: an agent commit says for whom. */
const authorLabel = (c: LogEntry) => (isAgentCommit(c) ? agentName([c]) : c.author);

/** `version` bumps whenever the branch changed elsewhere (the files signal,
 *  a revert, an agent session ending); `live` polls while an agent is present,
 *  because its commits land on the autosave debounce, after the signal.
 *  `manual`: the project commits by hand, so the panel lists what is waiting
 *  and the commit asks for a message. `readOnly`: a showcase, whose history
 *  can be read but takes no commit.
 *  `focusRequest`: bumped by the parent to put the cursor in the message
 *  field; `onFocusHandled` resets it, so the same request never focuses twice.
 *  `hidden`: on another sidebar tab, the panel stays mounted but neither
 *  loads nor polls until it is shown again.
 *  `onReverted`: an undo changed the files, the way typing would.
 *  `onJump`: opens a place an undo left as it is. */
export default function HistoryPanel({ projectId, branch, version = 0, live = false, manual = false, focusRequest = 0, onFocusHandled, readOnly = false, hidden = false, onReverted, onJump }: { projectId: string; branch: string; version?: number; live?: boolean; manual?: boolean; focusRequest?: number; onFocusHandled?: () => void; readOnly?: boolean; hidden?: boolean; onReverted?: () => void; onJump?: (p: LeftPlace) => void }) {
  /** null until this branch's log has arrived. */
  const [log, setLog] = useState<LogEntry[] | null>(null);
  /** An entry past the last one shown came back: there are older ones. */
  const [more, setMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('');
  const [diff, setDiff] = useState<{ view: CommitView; patch: string } | null>(null);
  const [undoing, setUndoing] = useState(false);
  /** What the last undo left as it is. */
  const [left, setLeft] = useState<{ list: RevertLeft; undo?: () => void } | null>(null);
  useEffect(() => setLeft(null), [projectId, branch]);
  /** The version "Typeset changes since this version" compares with. */
  const [changesSince, setChangesSince] = useState<CommitView | null>(null);
  /** Folded autosave rows the person opened, by their oldest commit. */
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const toast = useToast();
  const dismissToast = useToastDismiss();
  const dialogs = useDialogs();
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  /** The checkpoint field, opened from the head's + (always open when the
   *  project commits by hand: committing is the work there). */
  const [composing, setComposing] = useState(false);
  const formShown = !readOnly && (manual || composing);
  /** Only the newest request may set the log: a poll can answer after a reload. */
  const seq = useRef(0);
  /** Entries on screen: a reload asks for as many, so "Show older" survives it. */
  const shown = useRef(0);
  const [gitTags, setGitTags] = useState<GitTag[]>([]);
  const tags = useMemo(() => tagsByCommit(gitTags), [gitTags]);
  const rows = useMemo<HistoryRow[]>(() => historyRows(log ?? [], tags), [log, tags]);

  const openDiff = async (view: CommitView) => {
    try {
      const d = await api.commitDiff(projectId, view.entry.hash);
      setDiff({ view, patch: d.patch });
    } catch (err: any) {
      toast(`Could not load diff: ${err.message}`, 'error');
    }
  };

  const loadPending = () => {
    if (!manual) { setPending(null); return; }
    api.changes(projectId, branch).then((r) => setPending(r.paths)).catch(() => setPending(null));
  };
  const load = () => {
    const n = ++seq.current;
    const limit = Math.min(RELOAD_MAX, Math.max(PAGE, shown.current));
    // one more than shown: whether it came tells if there are older ones
    api.log(projectId, branch, { limit: limit + 1 }).then(
      (l) => { if (n === seq.current) { setLog(l.slice(0, limit)); shown.current = Math.min(l.length, limit); setMore(l.length > limit); setFailed(false); } },
      () => { if (n === seq.current) setFailed(true); },
    );
    // the list reads the same without them
    api.gitTags(projectId, branch).then((t) => { if (n === seq.current) setGitTags(t); }, () => {});
    loadPending();
  };
  const showOlder = async () => {
    if (!log || loadingOlder) return;
    const n = seq.current;
    setLoadingOlder(true);
    try {
      const got = await api.log(projectId, branch, { skip: log.length, limit: PAGE + 1 });
      const page = got.slice(0, PAGE);
      // a reload since then answers for the whole list
      if (n !== seq.current) return;
      setLog((cur) => {
        const have = new Set((cur ?? []).map((c) => c.hash));
        // commits that landed on top since shift the page: drop what is already listed
        const next = [...(cur ?? []), ...page.filter((c) => !have.has(c.hash))];
        shown.current = next.length;
        return next;
      });
      setMore(got.length > PAGE);
    } catch (err: any) {
      toast(`Could not load older changes: ${err.message}`, 'error');
    } finally {
      setLoadingOlder(false);
    }
  };
  useEffect(() => { setLog(null); setFailed(false); setMore(false); setGitTags([]); setUnfolded(new Set()); shown.current = 0; }, [projectId, branch]);
  useEffect(() => { if (!hidden) load(); }, [projectId, branch, version, manual, hidden]);
  useEffect(() => {
    if (!focusRequest || hidden) return;
    setComposing(true);
    onFocusHandled?.();
  }, [focusRequest, hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Set when the field should take the caret as soon as it is drawn. */
  const focusField = useRef(false);
  useEffect(() => {
    if (focusRequest && !hidden) focusField.current = true;
  }, [focusRequest, hidden]);
  useEffect(() => {
    if (formShown && focusField.current) { focusField.current = false; inputRef.current?.focus(); }
  });
  const openForm = () => {
    // a second + on an empty field takes it away again
    if (formShown && !manual && !msg.trim()) { closeForm(); return; }
    if (formShown) { inputRef.current?.focus(); return; }
    focusField.current = true;
    setComposing(true);
  };
  const closeForm = () => {
    if (manual) return;
    setComposing(false);
    setMsg('');
    addRef.current?.focus();
  };
  // Typing changes the working tree without any signal reaching this panel.
  useEffect(() => {
    if (!manual || hidden) return;
    const t = setInterval(loadPending, 4000);
    return () => clearInterval(t);
  }, [manual, projectId, branch, hidden]);
  useEffect(() => {
    if (!live || hidden) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [live, projectId, branch, hidden]);

  /** Undoes the change titled `title` by reverting `hash` as a new commit, or with `redo` brings it back by
   *  reverting that commit; with manual commits the edits waiting go first, under a message the person gives. */
  const revert = async (hash: string, title: string, redo = false): Promise<{ ok: boolean; hash?: string; left?: LeftPlace[] } | null> => {
    const failed = `Could not ${redo ? 'redo' : 'undo'} “${title}”`;
    let checkpoint: string | undefined;
    if (manual) {
      const m = await askWaitingCommit(dialogs, projectId, [branch], { before: `${redo ? 'redoing' : 'undoing'} this change`, confirmLabel: 'Commit and undo' });
      if (m === null) return null;
      checkpoint = m;
    }
    try {
      const res = await api.revertCommits(projectId, branch, [hash], `${redo ? 'Redo' : 'Undo'} “${title}”`, localUser().name, checkpoint, true);
      load();
      if (res.ok) onReverted?.();
      if (res.left) setLeft({ list: revertLeft(res.left, { did: `“${title}” is ${redo ? 'back' : 'undone'}`, failed }), undo: !redo && res.hash ? () => redoIt(res.hash!, title) : undefined });
      return res;
    } catch (err: any) {
      const places = leftOf(err);
      if (places) { setLeft({ list: revertLeft(places, { failed }) }); return null; }
      // The server's conflict message already opens with "Could not revert".
      toast(/^Could not revert/.test(err.message) ? err.message : `Could not undo: ${err.message}`, 'error');
      return null;
    }
  };
  const redoIt = (undoHash: string, title: string) => {
    setLeft(null);
    dismissToast('history-redo');
    void revert(undoHash, title, true).then((r) => {
      if (r && !r.left) toast(r.ok ? `Redid “${title}”` : 'Nothing to redo — the change is already back', r.ok ? 'ok' : 'info');
    });
  };
  const undo = async (view: CommitView) => {
    if (undoing) return;
    setUndoing(true);
    try {
      const res = await revert(view.entry.hash, view.title);
      if (!res) return;
      setDiff(null);
      if (!res.ok) { toast('Nothing to undo — this change is already undone', 'info'); return; }
      const undoHash = res.hash;
      toast(`Undid “${view.title}”${res.left ? `, except in ${res.left.length} ${res.left.length === 1 ? 'place' : 'places'}` : ''}`, 'ok', undoHash ? {
        label: 'Redo',
        testId: 'history-redo',
        key: 'history-redo',
        onClick: () => redoIt(undoHash, view.title),
      } : undefined);
    } finally {
      setUndoing(false);
    }
  };

  const commit = async () => {
    if (manual && !msg.trim()) { toast('Write a commit message first', 'info'); return; }
    const message = msg.trim() || 'Checkpoint';
    try {
      const res = await api.commit(projectId, branch, message, localUser().name);
      const noun = manual ? 'commit' : 'checkpoint';
      toast(res.committed ? `Saved ${noun}` : `No changes since the last ${noun}`, res.committed ? 'ok' : 'info');
      setMsg('');
      if (!manual) { setComposing(false); addRef.current?.focus(); }
      load();
    } catch (err: any) {
      toast(`Checkpoint failed: ${err.message}`, 'error');
    }
  };

  const person = (c: LogEntry) => (c.author && c.author !== NO_PERSON ? authorLabel(c) : '');
  /** Everyone a commit names: its author, then the people who typed with them. */
  const people = (cs: LogEntry[]) => cs.flatMap((c) => [person(c), ...(c.coAuthors ?? [])]).filter(Boolean);
  const SHARED_SAVE = 'Everyone whose changes are in this save. One save can’t say whose line is whose.';
  const span = (from: string, to: string) => {
    if (!sameDay(from, to)) return `${dateTime(from)} – ${dateTime(to)}`;
    return clockTime(from) === clockTime(to) ? dateTime(from) : `${dateTime(from)} – ${clockTime(to)}`;
  };
  const commitRow = (v: CommitView) => {
    const c = v.entry;
    return (
      <button
        key={c.hash}
        className={`history__item history__item--${v.kind}`}
        title={`${c.message}\n${c.hash.slice(0, 10)} — click to see changes`}
        data-testid={`commit-${c.hash.slice(0, 7)}`}
        data-kind={v.kind}
        onClick={() => void openDiff(v)}
      >
        {/* every row has its glyph, so every title starts at the same x */}
        <span className="history__glyph">
          {v.kind === 'checkpoint'
            ? <span className="history__mark" data-tip="A checkpoint someone named" data-testid="checkpoint-mark"><IconBookmark size="s" /></span>
            : <span className={`history__dot${v.kind === 'agent' ? ' history__dot--agent' : ''}`} aria-hidden="true" data-testid={v.kind === 'agent' ? 'agent-commit-dot' : undefined} />}
        </span>
        <span className="history__text">
          <span className="history__msg">{v.kind === 'checkpoint' && <span className="visually-hidden">Checkpoint: </span>}{v.title}</span>
          {tags.has(c.hash) && (
            <span className="history__tags" data-testid="history-tags">
              {tags.get(c.hash)!.map((t) => <span key={t} className="history__tag"><IconTag size="s" /><span className="visually-hidden">Tag </span>{t}</span>)}
            </span>
          )}
          <span className="history__meta">
            <span data-tip={c.coAuthors?.length ? SHARED_SAVE : undefined} data-testid="history-people">{peopleSummary(people([c]))}</span>
            {person(c) || c.coAuthors?.length ? ' · ' : ''}{dateTime(c.date)}
          </span>
          {!!c.files?.length && <span className="history__files" data-testid="history-files">{filesSummary(c.files, c.fileCount)}</span>}
        </span>
      </button>
    );
  };

  return (
    <Panel
      title="History"
      bodyClassName="panel__body--list"
      actions={!readOnly && (
        <button
          ref={addRef}
          className="btn btn--ghost btn--small btn--icon"
          onClick={openForm}
          aria-expanded={manual ? undefined : formShown}
          aria-label={manual ? 'Commit' : 'Save a checkpoint'}
          data-tip={manual ? 'Commit' : 'Save a checkpoint'}
          data-testid="history-new-checkpoint"
        ><IconPlus /></button>
      )}
    >
    <div className="panel-list" data-testid="history-panel">
      {formShown && <div className="history__form">
        <input
          ref={inputRef}
          className="input"
          placeholder={manual ? 'Commit message' : 'Checkpoint message'}
          aria-label={manual ? 'Commit message' : 'Checkpoint message'}
          value={msg}
          data-testid="commit-message"
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit();
            else if (e.key === 'Escape' && !manual) { e.preventDefault(); e.stopPropagation(); closeForm(); }
          }}
        />
        <button className="btn btn--tinted" onClick={commit} data-testid="commit-button">{manual ? 'Commit' : 'Save'}</button>
      </div>}
      {manual && pending && !readOnly && (
        <div className="history__pending" data-testid="uncommitted-changes" title={pending.join('\n')}>
          {pending.length === 0 ? 'No uncommitted changes' : `${pending.length} ${pending.length === 1 ? 'file' : 'files'} not committed yet: ${pending.slice(0, 3).join(', ')}${pending.length > 3 ? ', …' : ''}`}
        </div>
      )}
      {failed && <LoadError text="Couldn’t load the history." onRetry={load} testId="history-error" />}
      {log === null && !failed && <p className="history__empty" data-testid="history-loading">Loading the history…</p>}
      {rows.map((r) => (r.kind === 'commit' ? commitRow(r.view) : (
        <div key={`autosaves:${r.key}`} className="history__group" data-testid="history-autosaves">
          <button
            className="history__item history__item--group"
            aria-expanded={unfolded.has(r.key)}
            data-tip="Show each autosave"
            data-testid="history-autosaves-toggle"
            onClick={() => setUnfolded((u) => { const next = new Set(u); if (!next.delete(r.key)) next.add(r.key); return next; })}
          >
            <span className="history__glyph">
              <span className={`history__chev${unfolded.has(r.key) ? ' history__chev--open' : ''}`} aria-hidden="true"><IconChevronRight size="s" /></span>
            </span>
            <span className="history__text">
              <span className="history__msg">{r.views.length} autosaves</span>
              <span className="history__meta">
                {people(r.views.map((v) => v.entry)).length > 0 && <span data-tip={SHARED_SAVE} data-testid="history-people">{peopleSummary(people([...r.views].reverse().map((v) => v.entry)))} · </span>}
                {span(r.views[r.views.length - 1].entry.date, r.views[0].entry.date)}
              </span>
              {r.files.length > 0 && <span className="history__files" data-testid="history-files">{filesSummary(r.files, r.fileCount)}</span>}
            </span>
          </button>
          {unfolded.has(r.key) && <div className="history__sub">{r.views.map((v) => commitRow(v))}</div>}
        </div>
      )))}
      {log && more && !failed && (
        <button className="btn btn--small history__older" onClick={() => void showOlder()} aria-disabled={loadingOlder} data-testid="history-older">
          {loadingOlder ? 'Loading older changes…' : 'Show older'}
        </button>
      )}
      {log?.length === 0 && !failed && <p className="history__empty">No history yet on this branch.</p>}

      {diff && (
        <Modal onClose={() => setDiff(null)} label={`Changes in “${diff.view.title}”`} size="l" testId="diff-dialog">
          <h2 style={{ marginBottom: 2 }}>{diff.view.title}</h2>
          <p className="modal__sub" data-testid="diff-people">{[peopleSummary(people([diff.view.entry]), 8), dateTime(diff.view.entry.date), diff.view.entry.hash.slice(0, 10)].filter(Boolean).join(' · ')}</p>
          <DiffView patch={diff.patch} />
          <div className="modal__row history__diff-actions">
            <button className="btn" onClick={() => setDiff(null)} data-testid="diff-close">Close</button>
            {!readOnly && (
              <button className="btn" onClick={() => { setChangesSince(diff.view); setDiff(null); }} data-testid="diff-changes-pdf" data-tip="A PDF of the document as it is now, with everything that changed since this version marked">
                Typeset changes since this version
              </button>
            )}
            {!readOnly && diff.view.entry.parents !== 0 && !!diff.patch.trim() && (
              <button className="btn" onClick={() => void undo(diff.view)} aria-disabled={undoing} data-testid="diff-undo" data-tip="Makes a new commit that takes this change back out; History keeps both">
                Undo this change
              </button>
            )}
          </div>
        </Modal>
      )}
      {left && <RevertLeftDialog left={left.list} onUndo={left.undo} onClose={() => setLeft(null)} onJump={(p) => { setLeft(null); setDiff(null); onJump?.(p); }} />}
      {changesSince && (
        <ChangesPdfDialog
          projectId={projectId}
          branch={branch}
          since={{ hash: changesSince.entry.hash, title: tags.get(changesSince.entry.hash)?.[0] ?? changesSince.title, date: dateTime(changesSince.entry.date) }}
          onClose={() => setChangesSince(null)}
        />
      )}
    </div>
    </Panel>
  );
}
