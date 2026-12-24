import * as store from './store.js';
import * as gitops from './gitops.js';
import { activitySnapshot, noteEdit } from './activity.js';
import { db } from './db/index.js';
import { scheduleAutopush } from './autopush.js';
import { autosavePending, openProjects, protectedProjects, signalAgentWrite, signalCommitted, signalRemoteChanged } from './collab.js';
import { pullIntoEditors } from './pull.js';
import { explainSyncFailure, isLinked, unattendedRemote } from './remotesync.js';
import { storageRefusal } from './storage.js';
import { plainFailure } from './sync-errors.js';
import { outlivedRewrite } from './rewriting.js';

/**
 * Autopull: while someone has main open, the server looks at the linked
 * repository and brings new commits into the open editors. One look per
 * project however many tabs it has. It asks instead of being told because a
 * self-hosted instance is often unreachable from the git host.
 *
 * A project nobody has open is looked at too, for Home and for assistants, but
 * much less often, and first with one request that fetches nothing
 * (closedTick). Nobody is there to answer a question then: a conflict or a
 * refused token waits, unchanged, for the next person who opens it. Who opens
 * a project gets a look at once.
 *
 * In-process state, rebuilt by the next look after a restart.
 */

/** No tab in view: menus ask for the status every 90 s while theirs is. */
const IN_VIEW_MS = 3 * 60_000;
const AWAY_MS = 5 * 60_000;
const MAX_BACKOFF_MS = 15 * 60_000;
/** A host that did not answer this often in a row is worth telling people; once is not. */
const TELL_AFTER = 3;

const numberFrom = (raw: string | undefined, otherwise: number, ok: (n: number) => boolean) => {
  const n = raw?.trim() ? Number(raw) : NaN;
  return ok(n) ? n : otherwise;
};
/** How often a project nobody has open is looked at; 0: never. */
export const closedMs = (): number => numberFrom(process.env.AUTOPULL_CLOSED_MS, 15 * 60_000, (n) => n === 0 || n >= 100);
/** Untouched for longer, a project is not looked at until someone opens it. */
const closedDays = () => numberFrom(process.env.AUTOPULL_CLOSED_DAYS, 30, (n) => n > 0);
const closedAtOnce = () => numberFrom(process.env.AUTOPULL_CLOSED_AT_ONCE, 2, (n) => Number.isInteger(n) && n > 0);
/** Untouched for this long, a project is looked at QUIET_TIMES less often. */
const QUIET_AFTER_MS = 7 * 86_400_000;
const QUIET_TIMES = 4;
const MAX_CLOSED_BACKOFF_MS = 6 * 60 * 60_000;
/** A host that is back is noticed within about this, for all its projects. */
const MAX_DOWN_MS = 60 * 60_000;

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
  /** Someone has main open. */
  open: boolean;
  /** Nobody had it open since the last person did, or the last look was one nobody waited for. */
  away: boolean;
  /** When a look is due while nobody has. */
  nextAt: number;
  /** The host's commit that main was last seen to have. */
  tip: string;
  /** Both heads when a look found it must wait for a person. */
  stuck: string;
  /** The host refuses the account: no more looks until someone opens the project or changes the token. */
  stopped: boolean;
  /** The last look failed on the host, not on the project: `down` says when to ask again. */
  outage: boolean;
  /** The last look made way for an autosave. */
  deferred: boolean;
}
const states = new Map<string, State>();

function stateOf(id: string): State {
  let s = states.get(id);
  if (!s) { s = { lastAt: 0, inViewAt: Date.now(), failures: 0, running: null, pulled: null, paused: null, conflict: null, open: false, away: false, nextAt: 0, tip: '', stuck: '', stopped: false, outage: false, deferred: false }; states.set(id, s); }
  return s;
}

/** After making way for an autosave, which is done within seconds. */
const DEFERRED_MS = 60_000;
/** Failures only the owner or the host's administrator can end. */
const REFUSED = new Set(['no-connection', 'token-invalid', 'no-access', 'repo-missing']);
/** Host failures that say nothing about the project. */
const HOST_DOWN = new Set(['unreachable', 'busy']);

/** Someone is here: they get a look at once, and are not told of an outage that may be over. */
function opened(s: State): void {
  if (s.open) return;
  s.open = true;
  if (!s.away) return;
  Object.assign(s, { away: false, inViewAt: Date.now(), lastAt: 0, failures: 0, stopped: false });
  if (s.paused && HOST_DOWN.has(s.paused.code ?? '')) s.paused = null;
}

/** Only one of several servers on a database pulls a project (docs/SCALING.md). */
const claim = async (id: string): Promise<boolean> => (await db().claimProject?.(id)) ?? true;
const release = (id: string): void => { void db().releaseProject?.(id).catch(() => {}); };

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
  for (const [id, s] of states) {
    if (open.has(id)) opened(s);
    else if (!s.running) {
      if (s.open) { release(id); s.away = true; }
      s.open = false;
      if (!closed.has(id)) states.delete(id);
    }
  }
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

/** The projects to look at while nobody has them open, as last listed. */
const closed = new Map<string, { host: string; quiet: boolean }>();
let listedAt = 0;
let listing: Promise<void> | null = null;
let closedActive = 0;
/** Hosts that did not answer: none of their projects is asked for before `until`. */
const down = new Map<string, { failures: number; until: number }>();

/** Between three and five quarters of `ms`, so that looks do not come in bursts. */
const jittered = (ms: number) => ms * (0.75 + Math.random() / 2);
const backedOff = (ms: number, failures: number, max = MAX_CLOSED_BACKOFF_MS) => jittered(Math.min(ms * 2 ** Math.min(failures, 20), Math.max(ms, max)));

async function listClosed(now: number): Promise<void> {
  const [metas, activity, opens] = await Promise.all([db().listMeta(), activitySnapshot(), db().lastProjectOpens()]);
  const time = (iso: string | undefined) => (iso && Date.parse(iso)) || 0;
  closed.clear();
  for (const m of metas) {
    const link = m.autopull === true && !m.deletedAt && !protectedProjects.has(m.id) && store.remoteLink(m);
    if (!link) continue;
    const idle = now - Math.max(time(m.createdAt), time(activity.get(m.id)?.lastEdit?.at), time(opens.get(m.id)));
    if (idle > closedDays() * 86_400_000) continue;
    let host = '';
    try { host = new URL(link.cloneUrl).host; } catch { /* the look says what is wrong */ }
    closed.set(m.id, { host, quiet: idle > QUIET_AFTER_MS });
    if (!states.has(m.id)) stateOf(m.id).nextAt = now + Math.random() * closedMs();
  }
  for (const [id, s] of states) if (!closed.has(id) && !s.open && !s.running) states.delete(id);
}

/** One round over the projects nobody has open. */
export function closedTick(now = Date.now()): void {
  const every = closedMs();
  if (!every || stopped) return;
  if (!listing && now - listedAt >= Math.min(5 * 60_000, every / 3)) {
    listedAt = now;
    listing = listClosed(now).catch((err) => console.error('[autopull] could not list the projects:', (err as Error).message)).finally(() => { listing = null; });
  }
  if (closedActive >= closedAtOnce()) return;
  const open = openProjects('main');
  const due = [...closed].map(([id, c]) => ({ id, ...c, s: states.get(id) }))
    .filter(({ id, s, host }) => s && !s.running && !s.stopped && s.nextAt <= now && !open.has(id) && !((down.get(host)?.until ?? 0) > now))
    .sort((a, b) => a.s!.nextAt - b.s!.nextAt);
  for (const { id } of due.slice(0, closedAtOnce() - closedActive)) {
    closedActive += 1;
    void look(id, true).finally(() => { closedActive -= 1; if (!stopped) setImmediate(closedTick); });
  }
}

/** How a host answered a look that nobody waits for. */
function noteHost(host: string, answered: boolean): void {
  if (answered || !host) { down.delete(host); return; }
  const failures = (down.get(host)?.failures ?? 0) + 1;
  down.set(host, { failures, until: Date.now() + backedOff(closedMs(), failures - 1, MAX_DOWN_MS) });
}

let timer: NodeJS.Timeout | null = null;
export function startAutopull(): void {
  stopped = false;
  timer ??= setInterval(() => { autopullTick(); closedTick(); }, Math.min(5000, pollMs() / 2, (closedMs() || Infinity) / 2)).unref();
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
  opened(s);
  s.inViewAt = Date.now();
  // While looks work, theirs is the fetch every menu's counts come from.
  const sharedMs = s.lastAt && !s.failures ? pollMs() * 2 : 0;
  return { pulled: s.pulled, paused: s.paused, sharedMs };
}

/** Why new commits do not come in by themselves, for a caller who is no tab. */
export const autopullPause = (id: string): AutopullPause | null => states.get(id)?.paused ?? null;

/** Look again soon and forget why it paused: someone pulled, switched the
 *  branch, changed the token or the setting. */
export function resetAutopull(id: string): void {
  const s = states.get(id);
  if (!s) return;
  Object.assign(s, { lastAt: 0, failures: 0, paused: null, conflict: null, host: undefined, nextAt: 0, tip: '', stuck: '', stopped: false });
}
/** A new account token may be the one a paused project was waiting for. */
export function retryFailedAutopulls(): void {
  for (const [id, s] of states) if (s.failures) resetAutopull(id);
}
export function cancelAutopull(id: string): void {
  if (!states.get(id)?.running) release(id);
  states.delete(id);
  closed.delete(id);
}

/** Look now, joining a look already running. True when main has everything the host has. */
export const pullNow = (id: string): Promise<boolean> => look(id, false);

function look(id: string, unasked: boolean): Promise<boolean> {
  const s = stateOf(id);
  if (unasked && !s.running) s.away = true;
  if (!s.running) s.deferred = false;
  s.running ??= claim(id).then((mine) => mine && examine(id, s, unasked)).catch((err) => {
    console.warn(`[autopull] ${id}: ${String((err as Error)?.message).slice(0, 300)}`);
    return false;
  }).finally(() => {
    if (!s.open || states.get(id) !== s) release(id);
    s.running = null;
    s.lastAt = Date.now();
    s.nextAt = s.lastAt + (s.deferred ? jittered(Math.min(DEFERRED_MS, closedMs() / 4)) : backedOff(closedMs() * (closed.get(id)?.quiet ? QUIET_TIMES : 1), s.outage ? 0 : s.failures));
  });
  return s.running;
}

async function examine(id: string, s: State, unasked: boolean): Promise<boolean> {
  const before = s.paused?.id;
  const pause: Pause = (reason, message, about) => {
    if (reason === 'failed') { s.conflict = null; s.stuck = ''; } // this replaces their notice: they are found and told again
    const since = s.paused?.reason === reason ? s.paused.since : new Date().toISOString();
    s.paused = { id: `${reason}:${reason === 'failed' ? since : about}`, since, reason, message, ...(reason === 'failed' ? { code: about } : {}) };
    return false;
  };
  let pulled = false;
  const failures = s.failures;
  s.outage = false;
  try {
    pulled = await attempt(id, s, pause, unasked);
    if (s.failures === failures) s.failures = 0;
  }
  catch (err: any) {
    s.failures += 1;
    const message = plainFailure(err, 'New commits could not be brought in. Pull to try again.');
    if (s.failures >= TELL_AFTER) pause('failed', message, 'unknown');
  }
  if (pulled) { s.paused = null; s.conflict = null; s.stopped = false; }
  if (s.paused?.id !== before) signalRemoteChanged(id);
  return pulled;
}

type Pause = (reason: AutopullPause['reason'], message: string, about: string) => boolean;
const named = (files: string[]) => (files.length > 2 ? `${files[0]} and ${files.length - 1} other files` : files.join(' and '));

async function attempt(id: string, s: State, pause: Pause, unasked: boolean): Promise<boolean> {
  const wanted = async (): Promise<store.ProjectMeta | null> => {
    const meta = await store.readMeta(id).catch(() => null);
    return meta && meta.autopull === true && !meta.deletedAt && store.remoteLink(meta) && !protectedProjects.has(id) ? meta : null;
  };
  const meta = await wanted();
  if (!meta) { s.paused = null; return false; }
  if (outlivedRewrite(id)) return false; // its repo lock may be held for long, and the other projects wait for this look
  const l = await unattendedRemote(meta, 'pull');
  if (!isLinked(l)) {
    s.failures += 1;
    s.stopped = true;
    return pause('failed', l.error, l.code ?? 'unknown');
  }
  const { label } = l.provider;
  let now: Awaited<ReturnType<typeof gitops.pollRemote>>;
  const host = closed.get(id)?.host ?? '';
  const known = async (err: unknown): Promise<false> => {
    const why = await explainSyncFailure(l, err, 'fetch');
    s.outage = HOST_DOWN.has(why?.code ?? '');
    if (unasked && why) noteHost(host, !s.outage);
    if (!why) throw err;
    s.failures += 1;
    // A host may refuse once by mistake, but not a token it does not know.
    s.stopped = why.code === 'token-invalid' || (REFUSED.has(why.code ?? '') && s.failures >= TELL_AFTER);
    if ((why.code === 'unreachable' || why.code === 'busy') && s.failures < TELL_AFTER) return false;
    pause('failed', why.error, why.code ?? 'unknown');
    return false;
  };
  try {
    if (unasked) {
      const tip = await gitops.remoteTip(id, l.remoteBranch, l.url);
      noteHost(host, true);
      if (tip === s.tip) return true;
      const head = await gitops.branchHead(id, 'main');
      if (s.stuck === `${head}:${tip}`) return false;
      if (await gitops.isAncestor(id, tip, head)) { s.tip = tip; return true; }
    }
    now = await gitops.pollRemote(id, l.remoteBranch, l.url);
  } catch (err) { return known(err); }
  if (!now.behind) { s.tip = now.tip; return true; }
  const heads = `${now.head}:${now.tip}`;
  if (s.conflict === heads) return false;
  // Committed here, those edits would miss the autopush that follows an autosave.
  const deferred = () => { if (unasked && autosavePending(id, 'main')) s.deferred = true; return s.deferred; };
  if (deferred()) return false;
  // What nobody is there to see leaves the server with the next person's commit.
  const push = () => !unasked || openProjects('main').has(id);
  const full = await storageRefusal(meta.ownerId, undefined, 0, 'pull');
  if (full) return pause('failed', full.error, 'storage');

  let r: Awaited<ReturnType<typeof pullIntoEditors>>;
  try { r = await pullIntoEditors(id, {
    remoteBranch: l.remoteBranch,
    url: l.url,
    tip: now.tip,
    commit: meta.manualCommits === true ? false : {},
    push,
    still: async () => {
      const m = await wanted();
      return !!m && !stopped && !deferred() && store.remoteLink(m)!.remoteBranch === l.remoteBranch && (m.manualCommits === true) === (meta.manualCommits === true);
    },
  }); }
  catch (err) { return known(err); }
  if (s.deferred && r.kind === 'current') return false;
  if (r.kind === 'conflict' || r.kind === 'uncommitted') s.stuck = `${await gitops.branchHead(id, 'main')}:${now.tip}`;
  if (r.kind === 'conflict') {
    s.conflict = s.stuck;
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
    if (r.merged && push()) scheduleAutopush(id);
  }
  return true;
}
