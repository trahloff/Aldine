import * as store from './store.js';
import * as gitops from './gitops.js';
import { noteEdit } from './activity.js';
import { scheduleAutopush } from './autopush.js';
import { openProjects, protectedProjects, signalAgentWrite, signalCommitted, signalRemoteChanged } from './collab.js';
import { pullIntoEditors } from './pull.js';
import { explainSyncFailure, isLinked, linkedRemote } from './remotesync.js';
import { storageRefusal } from './storage.js';
import { plainFailure } from './sync-errors.js';

/**
 * Autopull: while someone has main open, the server looks at the linked
 * repository and brings new commits into the open editors. One look per
 * project however many tabs it has, and none for a project nobody has open;
 * the next to open it gets a look at once. It asks instead of being told
 * because a self-hosted instance is often unreachable from the git host.
 * In-process state, rebuilt by the next look after a restart.
 */

/** No tab in view: menus ask for the status every 90 s while theirs is. */
const IN_VIEW_MS = 3 * 60_000;
const AWAY_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;
/** A host that did not answer this often in a row is worth telling people; once is not. */
const TELL_AFTER = 3;

export function pollMs(): number {
  const n = Number(process.env.AUTOPULL_POLL_MS || 30_000);
  return Number.isFinite(n) && n >= 100 ? n : 30_000;
}

/** Why new commits are not coming in. `id` names the occasion, so a tab says it once. */
export interface AutopullPause { id: string; since: string; reason: 'conflict' | 'uncommitted' | 'failed'; message: string; code?: string }
export interface AutopullState { pulled: { at: string; commits: number } | null; paused: AutopullPause | null }

interface State extends AutopullState {
  lastAt: number;
  inViewAt: number;
  failures: number;
  running: Promise<boolean> | null;
  /** Both heads of a conflict: unchanged, it needs no second try. */
  conflict: string | null;
  /** Of the linked repository, '' without one; undefined until it is looked up. */
  host?: string;
}
const states = new Map<string, State>();

function stateOf(id: string): State {
  let s = states.get(id);
  if (!s) { s = { lastAt: 0, inViewAt: Date.now(), failures: 0, running: null, pulled: null, paused: null, conflict: null }; states.set(id, s); }
  return s;
}

function waitMs(s: State, now: number): number {
  const base = pollMs();
  if (s.failures) return Math.min(base * 2 ** s.failures, MAX_BACKOFF_MS);
  return now - s.inViewAt < IN_VIEW_MS ? base : Math.max(base, AWAY_MS);
}

/** Looks at the same time: each starts several git processes. */
const AT_ONCE = 6;
/** One that takes longer waits for its host, not for this machine, and makes
 *  room for the next; so many may wait, and so many of them for one host. */
const slowMs = () => gitops.stallSeconds() * 1000 / 6;
const WAITING_AT_ONCE = 24;
const PER_HOST = 16;
let active = 0;
let waiting = 0;
const perHost = new Map<string, number>();
let stopped = false;

/** One round over the projects open right now: those waiting longest first,
 *  and after them those whose last look failed. */
export function autopullTick(now = Date.now()): void {
  const open = openProjects('main');
  for (const [id, s] of states) if (!open.has(id) && !s.running) states.delete(id);
  const due = [...open].map((id) => ({ id, s: stateOf(id) }))
    .filter(({ s }) => !s.running && now - s.lastAt >= waitMs(s, now))
    .sort((a, b) => Number(a.s.failures > 0) - Number(b.s.failures > 0) || a.s.lastAt - b.s.lastAt);
  const unknown = due.filter(({ s }) => s.host === undefined);
  if (unknown.length) {
    void Promise.all(unknown.map(async ({ id, s }) => { s.host = await hostOf(id); })).then(() => { if (!stopped) autopullTick(); });
  }
  for (const { id, s } of due) {
    if (active >= AT_ONCE || waiting >= WAITING_AT_ONCE) return;
    if (s.host === undefined || (perHost.get(s.host) ?? 0) >= PER_HOST) continue;
    visit(id, s.host);
  }
}

async function hostOf(id: string): Promise<string> {
  try { return new URL(store.remoteLink(await store.readMeta(id))!.cloneUrl).host; } catch { return ''; }
}

function visit(id: string, host: string): void {
  const next = () => { if (!stopped) setImmediate(autopullTick); };
  let slow = false;
  active += 1;
  perHost.set(host, (perHost.get(host) ?? 0) + 1);
  const t = setTimeout(() => { slow = true; active -= 1; waiting += 1; next(); }, slowMs());
  void pullNow(id).finally(() => {
    clearTimeout(t);
    if (slow) waiting -= 1; else active -= 1;
    const left = perHost.get(host)! - 1;
    if (left) perHost.set(host, left); else perHost.delete(host);
    next();
  });
}

let timer: NodeJS.Timeout | null = null;
export function startAutopull(): void {
  stopped = false;
  timer ??= setInterval(() => autopullTick(), Math.min(5000, pollMs() / 2)).unref();
}
/** For shutdown: no new pulls. */
export function stopAutopull(): void {
  stopped = true;
  if (timer) clearInterval(timer);
  timer = null;
}

/** What the branch menu shows. A tab asking is a tab in view. */
export function autopullStatus(id: string): AutopullState & { sharedMs: number } {
  const s = stateOf(id);
  s.inViewAt = Date.now();
  // While looks work, theirs is the fetch every menu's counts come from.
  const sharedMs = s.lastAt && !s.failures ? pollMs() * 2 : 0;
  return { pulled: s.pulled, paused: s.paused, sharedMs };
}

/** Look again soon and forget why it paused: someone pulled, switched the
 *  branch, changed the token or the setting. */
export function resetAutopull(id: string): void {
  const s = states.get(id);
  if (!s) return;
  Object.assign(s, { lastAt: 0, failures: 0, paused: null, conflict: null, host: undefined });
}
/** A new account token may be the one a paused project was waiting for. */
export function retryFailedAutopulls(): void {
  for (const [id, s] of states) if (s.failures) resetAutopull(id);
}
export function cancelAutopull(id: string): void { states.delete(id); }

/** Look now, joining a look already running. True when main has everything the host has. */
export function pullNow(id: string): Promise<boolean> {
  const s = stateOf(id);
  s.running ??= look(id, s).finally(() => { s.running = null; s.lastAt = Date.now(); });
  return s.running;
}

async function look(id: string, s: State): Promise<boolean> {
  const before = s.paused?.id;
  const pause: Pause = (reason, message, about) => {
    const since = s.paused?.reason === reason ? s.paused.since : new Date().toISOString();
    s.paused = { id: `${reason}:${reason === 'failed' ? since : about}`, since, reason, message, ...(reason === 'failed' ? { code: about } : {}) };
    return false;
  };
  let pulled = false;
  const failures = s.failures;
  try {
    pulled = await attempt(id, s, pause);
    if (s.failures === failures) s.failures = 0;
  }
  catch (err: any) {
    s.failures += 1;
    const message = plainFailure(err, 'New commits could not be brought in. Pull to try again.');
    if (s.failures >= TELL_AFTER) pause('failed', message, 'unknown');
  }
  if (pulled) { s.paused = null; s.conflict = null; }
  if (s.paused?.id !== before) signalRemoteChanged(id);
  return pulled;
}

type Pause = (reason: AutopullPause['reason'], message: string, about: string) => boolean;
const named = (files: string[]) => (files.length > 2 ? `${files[0]} and ${files.length - 1} other files` : files.join(' and '));

async function attempt(id: string, s: State, pause: Pause): Promise<boolean> {
  const wanted = async (): Promise<store.ProjectMeta | null> => {
    const meta = await store.readMeta(id).catch(() => null);
    return meta && meta.autopull === true && !meta.deletedAt && store.remoteLink(meta) && !protectedProjects.has(id) ? meta : null;
  };
  const meta = await wanted();
  if (!meta) { s.paused = null; return false; }
  // Nobody clicked, so nobody's own token: the project's, else that of the person who linked it, as autopush does.
  const l = await linkedRemote(meta, store.remoteLink(meta)!.connectedBy ?? '');
  if (!isLinked(l)) {
    s.failures += 1;
    return pause('failed', 'The account that linked this project can no longer pull it. Add a token for this project in Git access.', 'no-connection');
  }
  const { label } = l.provider;
  let now: Awaited<ReturnType<typeof gitops.pollRemote>>;
  const known = async (err: unknown): Promise<false> => {
    const why = await explainSyncFailure(l, err, 'fetch');
    if (!why) throw err;
    s.failures += 1;
    if ((why.code === 'unreachable' || why.code === 'busy') && s.failures < TELL_AFTER) return false;
    pause('failed', why.error, why.code ?? 'unknown');
    return false;
  };
  try { now = await gitops.pollRemote(id, l.remoteBranch, l.url); }
  catch (err) { return known(err); }
  if (!now.behind) return true;
  const heads = `${now.head}:${now.tip}`;
  if (s.conflict === heads) return false;
  const full = await storageRefusal(meta.ownerId, undefined, 0, 'pull');
  if (full) return pause('failed', full.error, 'storage');

  let r: Awaited<ReturnType<typeof pullIntoEditors>>;
  try { r = await pullIntoEditors(id, {
    remoteBranch: l.remoteBranch,
    url: l.url,
    tip: now.tip,
    commit: meta.manualCommits === true ? false : {},
    still: async () => {
      const m = await wanted();
      return !!m && store.remoteLink(m)!.remoteBranch === l.remoteBranch && (m.manualCommits === true) === (meta.manualCommits === true);
    },
  }); }
  catch (err) { return known(err); }
  if (r.kind === 'conflict') {
    s.conflict = `${await gitops.branchHead(id, 'main')}:${now.tip}`;
    return pause('conflict', `${label} and this project changed the same lines${r.conflicts.length ? ` in ${named(r.conflicts)}` : ''}. Nothing was changed here. Pull to settle it.`, now.tip);
  }
  if (r.kind === 'uncommitted') {
    return pause('uncommitted', meta.manualCommits
      ? `${label} has new commits to ${named(r.files)}, which has changes here that are not committed. Pull to commit them and take both.`
      : `${label} has ${named(r.files)}, which this project has as a file git ignores. Rename or delete it here to take ${label}'s.`, now.tip);
  }
  if (r.kind === 'pulled') {
    s.pulled = { at: new Date().toISOString(), commits: now.behind };
    noteEdit(id, 'main', null);
    signalAgentWrite(id, 'main'); // nobody typed this, so nobody's tab typesets it by itself
    signalCommitted(id, 'main');
    signalRemoteChanged(id);
    if (r.merged) scheduleAutopush(id);
  }
  return true;
}
