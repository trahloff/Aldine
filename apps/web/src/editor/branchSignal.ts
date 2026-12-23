import { useEffect, useRef } from 'react';
import { wsUrl } from '../basePath';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { electTypesetter, type TypesetPeer } from './autoTypeset';

/**
 * The branch's coordination channel: one ephemeral Yjs doc carrying stamped
 * keys the server sets — `v` (the file list changed), `a` (an agent wrote),
 * `ts`/`td` (an agent-caused typeset started / finished), `r` (any other
 * typeset finished), `c` (a commit landed; it changes the history only,
 * never the file list), `g` (autopull brought commits in or paused) — and one
 * state, `w` (since when typesets wait for a pull; 0: none does). The same doc's
 * awareness is the roster the auto-typeset election runs over (the server's
 * own state there is the agent's session, never eligible), which is why
 * both live in one hook: a second provider on this doc name would make a tab
 * elect its own other socket and freeze the branch's auto-typeset. The same
 * roster says who is on the branch and in which file (`user`, `file`): the
 * file docs' awareness covers only the file this tab shows (editor/docCache).
 */
export interface BranchSignalHandlers {
  onFilesChanged(): void;
  onAgentWrite(): void;
  onAgentTypesetStarted(): void;
  onAgentTypesetFinished(): void;
  /** A typeset no agent caused finished on the branch, this client's own included. */
  onTypesetFinished(): void;
  onCommitted(): void;
  onRemoteChanged?(): void;
  /** Typesets of the branch wait for a pull to finish, or no longer do. */
  onTypesetWaiting?(waiting: boolean): void;
  /** Everyone else on the branch, whenever that changes; [] once it closes. */
  onRoster?(peers: BranchPeer[]): void;
  /** The agent's session on the branch began, changed files, or ended (null). */
  onAgent?(agent: BranchAgent | null): void;
}

/** The agent's session as the server publishes it in this doc's awareness
 *  (collab.ts publishBranchAgent), whichever file this tab shows: `files`
 *  are the ones it wrote in the last minute. */
export interface BranchAgent { name: string; startedAt?: number; files: string[] }

export function branchAgentOf(states: Map<number, unknown>): BranchAgent | null {
  for (const state of states.values()) {
    const s = state as { user?: { name?: unknown; isAgent?: unknown; startedAt?: unknown }; files?: unknown } | null;
    if (!s?.user?.isAgent) continue;
    return {
      name: typeof s.user.name === 'string' ? s.user.name : 'Assistant',
      ...(typeof s.user.startedAt === 'number' ? { startedAt: s.user.startedAt } : {}),
      files: Array.isArray(s.files) ? s.files.filter((f): f is string => typeof f === 'string') : [],
    };
  }
  return null;
}

/** Someone else's tab on the branch, and the file it shows (null: none). */
export interface BranchPeer { clientId: number; name: string; color: string; avatar?: string; file: string | null }

/** What this tab tells the branch about itself. */
export interface BranchSelf { name: string; color: string; avatar?: string; file: string | null }

export interface BranchSignalHandle {
  /** Tell the branch this client changed the file list. */
  bumpFiles(): void;
  /** Whether this client is the branch's elected typesetter right now. */
  electedTypesetter(): boolean;
}

type SignalKey = 'v' | 'a' | 'ts' | 'td' | 'r' | 'c' | 'g';

/** A new `session` (a sign-in since the socket was refused) opens the channel again. */
export function useBranchSignal(
  projectId: string,
  branch: string,
  handlers: BranchSignalHandlers,
  eligible: boolean,
  session = 0,
  self?: BranchSelf,
  /** The document this tab typesets when that is not the main one. */
  typesets: string | null = null,
): BranchSignalHandle {
  const cbRef = useRef(handlers);
  cbRef.current = handlers;
  const selfRef = useRef(self);
  selfRef.current = self;
  const eligibleRef = useRef(eligible);
  eligibleRef.current = eligible;
  const typesetsRef = useRef(typesets);
  typesetsRef.current = typesets;
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const bumpRef = useRef<() => void>(() => {});
  const selfPublishRef = useRef<() => void>(() => {});

  const handleRef = useRef<BranchSignalHandle>({
    bumpFiles: () => bumpRef.current(),
    electedTypesetter: () => {
      const awareness = providerRef.current?.awareness;
      // No awareness at all (never connected, provider gone): a lone client
      // must never freeze because coordination is unavailable.
      if (!awareness) return true;
      const peers: TypesetPeer[] = [];
      awareness.getStates().forEach((state: unknown, clientId: number) => {
        const t = (state as { typeset?: { eligible?: boolean; visible?: boolean; document?: unknown } } | undefined)?.typeset;
        peers.push({ clientId, eligible: !!t?.eligible, visible: !!t?.visible, document: clientId === awareness.clientID ? typesetsRef.current : typeof t?.document === 'string' ? t.document : null });
      });
      // This client's own row is authoritative here and may not have reached
      // awareness yet; without it a lone tab would elect nobody and freeze.
      if (!peers.some((p) => p.clientId === awareness.clientID)) {
        peers.push({ clientId: awareness.clientID, eligible: eligibleRef.current, visible: document.visibilityState === 'visible', document: typesetsRef.current });
      }
      return electTypesetter(peers, typesetsRef.current) === awareness.clientID;
    },
  });

  useEffect(() => {
    const ydoc = new Y.Doc();
    const provider = new HocuspocusProvider({
      url: wsUrl('/collab'),
      name: `${projectId}::${branch}::.aldine/files-signal`,
      document: ydoc,
      // With auth enabled the server defines onAuthenticate, so a tokenless
      // provider never completes the handshake and this signal doc never syncs.
      // The real credential is the session cookie; this is just the trigger.
      token: 'aldine-session',
    });
    providerRef.current = provider;
    const map = ydoc.getMap<number>('signal');
    const last: Record<SignalKey, number> = { v: 0, a: 0, ts: 0, td: 0, r: 0, c: 0, g: 0 };
    // A client joining a branch an agent touched an hour ago must not replay
    // that stamp as a fresh edit and typeset on open: until the initial sync
    // has landed, the observer only records what it finds.
    let ready = false;
    const record = () => { for (const k of ['v', 'a', 'ts', 'td', 'r', 'c', 'g'] as SignalKey[]) last[k] = map.get(k) || 0; };

    const observer = () => {
      if (!ready) { record(); return; }
      const fire: Array<[SignalKey, () => void]> = [
        ['v', () => cbRef.current.onFilesChanged()],
        ['a', () => cbRef.current.onAgentWrite()],
        ['ts', () => cbRef.current.onAgentTypesetStarted()],
        ['td', () => cbRef.current.onAgentTypesetFinished()],
        ['r', () => cbRef.current.onTypesetFinished()],
        ['c', () => cbRef.current.onCommitted()],
        ['g', () => cbRef.current.onRemoteChanged?.()],
      ];
      for (const [key, run] of fire) {
        const v = map.get(key) || 0;
        if (v === last[key]) continue;
        last[key] = v;
        run();
      }
    };
    map.observe(observer);
    // This tab brings its copy of `w` to a server that restarted during the
    // wait: what stood there when the connection went is over.
    let oldWait = 0;
    let waiting = false;
    const onWait = () => {
      const since = map.get('w') || 0;
      const now = since > 0 && since !== oldWait;
      if (now !== waiting) { waiting = now; cbRef.current.onTypesetWaiting?.(now); }
    };
    map.observe(onWait);
    const onDisconnect = () => { oldWait = map.get('w') || 0; onWait(); };
    provider.on('disconnect', onDisconnect);
    bumpRef.current = () => { last.v = Date.now(); map.set('v', last.v); };

    const publish = () => {
      try {
        provider.setAwarenessField('typeset', {
          eligible: eligibleRef.current,
          visible: document.visibilityState === 'visible',
          document: typesetsRef.current,
        });
      } catch { /* not connected yet; the synced handler publishes again */ }
    };
    const publishSelf = () => {
      const me = selfRef.current;
      if (!me) return;
      try {
        provider.setAwarenessField('user', { name: me.name, color: me.color, ...(me.avatar ? { avatar: me.avatar } : {}) });
        provider.setAwarenessField('file', me.file);
      } catch { /* not connected yet; the synced handler publishes again */ }
    };
    selfPublishRef.current = publishSelf;
    const roster = () => {
      const awareness = provider.awareness;
      if (!awareness) return;
      const peers: BranchPeer[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (clientId === awareness.clientID) return;
        const { user, file } = state as { user?: { name?: unknown; color?: unknown; avatar?: unknown; isAgent?: unknown }; file?: unknown };
        // the server's own state here is the agent's session (onAgent), not a tab
        if (typeof user?.name !== 'string' || !user.name || user.isAgent) return;
        peers.push({ clientId, name: user.name, color: typeof user.color === 'string' ? user.color : 'var(--text-3)', ...(typeof user.avatar === 'string' ? { avatar: user.avatar } : {}), file: typeof file === 'string' ? file : null });
      });
      cbRef.current.onRoster?.(peers);
    };
    provider.awareness?.on('change', roster);

    const onSynced = () => { record(); ready = true; publish(); publishSelf(); };
    provider.on('synced', onSynced);
    let agentSeen = 'null';
    const onAwareness = () => {
      const agent = provider.awareness ? branchAgentOf(provider.awareness.getStates()) : null;
      const key = JSON.stringify(agent);
      if (key === agentSeen) return;
      agentSeen = key;
      cbRef.current.onAgent?.(agent);
    };
    provider.awareness?.on('change', onAwareness);
    const onVisibility = () => publish();
    document.addEventListener('visibilitychange', onVisibility);
    publish();
    publishSelf();

    return () => {
      map.unobserve(observer);
      map.unobserve(onWait);
      provider.off('disconnect', onDisconnect);
      if (waiting) cbRef.current.onTypesetWaiting?.(false);
      provider.awareness?.off('change', roster);
      cbRef.current.onRoster?.([]);
      selfPublishRef.current = () => {};
      provider.off('synced', onSynced);
      provider.awareness?.off('change', onAwareness);
      document.removeEventListener('visibilitychange', onVisibility);
      providerRef.current = null;
      bumpRef.current = () => {};
      provider.destroy();
      // A provider built from a url leaves its socket open on destroy.
      provider.configuration.websocketProvider.destroy();
      ydoc.destroy();
    };
  }, [projectId, branch, session]);

  // Eligibility changes (the auto toggle, the first .tex) without tearing the
  // socket down — the roster must reflect it before the next election.
  useEffect(() => {
    const provider = providerRef.current;
    if (!provider) return;
    try {
      provider.setAwarenessField('typeset', { eligible, visible: document.visibilityState === 'visible', document: typesets });
    } catch { /* not connected yet */ }
  }, [eligible, typesets]);

  // The file this tab shows moves without the socket: a file switch is the
  // next thing the branch hears.
  useEffect(() => { selfPublishRef.current(); }, [self?.name, self?.color, self?.file]);

  return handleRef.current;
}
