import fs from 'node:fs';
import path from 'node:path';
import * as gitops from './gitops.js';
import { branchOpen, docView, finishSaves, markTreeChanged, notifyCommitted, recoverTyped, rewriteUnderDocs } from './collab.js';
import { GIT_AT_WORK, shutRewrite, type Shut } from './rewriting.js';
import { config } from './config.js';
import { branchDir, projectDeleted, resetProjectOpenBranch } from './store.js';
import { listComments } from './comments.js';
import { forgetPdfUrls, withBranchTypesetsClosed } from './compile.js';
import { forgetBranch } from './activity.js';
import { forgetBranchMarks } from './since.js';
import { PlainError } from './sync-errors.js';
import { BRANCH_RE, nameKey, PROJECT_ID_RE, safeJoin } from './util.js';

/**
 * Taking the git host's commits into main and every open editor: the Pull
 * button, the agent's `pull`, autopull (autopull.ts) and "Keep both". People
 * may type all the while: see collab.rewriteUnderDocs.
 */

export type PullResult =
  | { kind: 'current' }
  /** Nothing changed. */
  | { kind: 'conflict'; conflicts: string[] }
  /** Nothing changed: these files have a version no commit holds. With `commit` they are files git ignores. */
  | { kind: 'uncommitted'; files: string[] }
  /** `merged`: main now has a commit of its own that the host lacks. */
  | { kind: 'pulled'; merged: boolean };

export interface PullOptions {
  remoteBranch: string;
  url: string;
  /** A commit already fetched (gitops.pollRemote); without it the branch is fetched here. */
  tip?: string;
  /** Commits what is waiting on main first; false leaves people's edits uncommitted and commits only an assistant's. */
  commit: { message?: string; author?: gitops.CommitAuthor } | false;
  /** Asked once the repo lock is held: false when what the caller decided on no longer holds. */
  still?: () => Promise<boolean>;
  /** Whether autopush may follow the commits made here; asked when they exist. Default: it may. */
  push?: () => boolean;
}

/** For the start, before anything reads or writes a checkout: a pull, merge,
 *  revert or reset the server was killed in is taken back. `alone`
 *  runs its argument unless another server may be in the middle of it. A
 *  project whose git still runs after `wait`, or whose files cannot be put back
 *  now, stays shut, as during any pull, until that is done; the server starts
 *  without it. */
export async function finishPulls(alone: (id: string, run: () => Promise<void>) => Promise<void> = (_id, run) => run(), wait = 10_000): Promise<void> {
  let names: string[] = [];
  try { names = fs.readdirSync(gitops.runningDir).filter((f) => f.endsWith('.json')); } catch { return; }
  const until = Date.now() + wait; // for all of them: the server does not listen yet
  const late: string[] = [];
  for (const name of names) {
    const id = name.slice(0, -5);
    const file = path.join(gitops.runningDir, name);
    let branch = 'main';
    try {
      branch = readNote(file).branch;
      if (PROJECT_ID_RE.test(id) && fs.existsSync(branchDir(id, branch))) {
        await alone(id, async () => {
          if (await gitops.gitSettled(id, until - Date.now())) await gitops.withRepoLock(id, () => takeBackHeld(id, file));
          else late.push(id);
        });
        if (late.includes(id)) void takeBackLater(id, branch, file, alone);
      } else fs.rmSync(file, { force: true });
    } catch (err) {
      if (err instanceof DamagedNote) dropDamaged(id, file);
      else if (fs.existsSync(file)) void takeBackLater(id, branch, file, alone, err);
    }
  }
}

/** No later start could use the note either. */
class DamagedNote extends Error {}
function dropDamaged(id: string, file: string): void {
  console.error(`[sync] ${id}: the note of a pull, merge or revert the server was stopped in is damaged, so nothing is taken back`);
  fs.rmSync(file, { force: true });
}
function readNote(file: string): { from: string; target: string; branch: string } {
  const text = fs.readFileSync(file, 'utf8');
  let note;
  try { note = JSON.parse(text); } catch { throw new DamagedNote(); }
  // One of 1.28 or older names no branch: it is of main.
  const { from, target, branch = 'main' } = note ?? {};
  if (![from, target].every((s) => typeof s === 'string' && /^[0-9a-f]{40,64}$/.test(s))) throw new DamagedNote();
  if (typeof branch !== 'string' || !BRANCH_RE.test(branch) || branch.includes('..')) throw new DamagedNote();
  return { from, target, branch };
}

async function takeBackHeld(id: string, file: string): Promise<void> {
  const { from, target, branch } = readNote(file);
  if (!fs.existsSync(branchDir(id, branch))) { fs.rmSync(file, { force: true }); return; } // deleted for good
  gitops.dropCopies(id);
  if (await gitops.noSuchCommit(id, from) || await gitops.noSuchCommit(id, target)) throw new DamagedNote();
  if (await gitops.undoFastForwardHeld(id, from, target, branch)) console.log(`[sync] ${id}: took back a pull, merge or revert the server was stopped in; it can be done again`);
  fs.rmSync(file, { force: true });
}

const FULL = 'The server has no free disk space left, so it cannot put back this project’s files after a pull, merge or revert that was cut off. Your text is safe. Free some space on the server, or ask the person who runs it; the project then opens by itself.';
const STUCK = 'The server cannot yet put back this project’s files after a pull, merge or revert that was cut off. Your text is safe. The server keeps trying and the project then opens by itself; if it does not, ask the person who runs the server to look at its log.';
/** Git often says only that it could not write a file. */
const LOW_SPACE = 100 * 1024 * 1024;
function diskFull(message: string): boolean {
  if (/ENOSPC|EDQUOT|no space left|quota exceeded/i.test(message)) return true;
  if (!/unable to (write|create)|write error|failed to write|short write/i.test(message)) return false;
  try { const { bavail, bsize } = fs.statfsSync(config.dataDir); return bavail * bsize < LOW_SPACE; } catch { return false; }
}

let pauses = { first: 5_000, longest: 5 * 60_000, asked: 10_000 };
/** Overridable for tests. */
export function _setPauses(p: typeof pauses): void { pauses = p; }

/** Ends once the files are whole or the note is of no use, however long that
 *  takes. Callers have shut the project and hold its repo lock. */
async function keepTakingBack(id: string, file: string, shut: Shut, alone: (id: string, run: () => Promise<void>) => Promise<void>, before?: unknown, locks: ReturnType<typeof gitops.locksIn> = []): Promise<void> {
  const said = new Set<string>();
  /** The project is being deleted for good. */
  let gone = false;
  let next = pauses.first;
  /** Sooner when somebody opens the project, but not at each of their requests. */
  const failed = (err: unknown) => {
    const message = String((err as Error)?.message ?? err);
    const full = diskFull(message);
    shut.message = full ? FULL : STUCK;
    const cause = full ? FULL : message.replaceAll(/\bfiles-[\w-]+/g, 'files');
    if (!said.has(cause)) {
      console.error(`[sync] ${id}: could not take back a pull, merge or revert that was cut off${full ? ', because the disk is full' : ''}: ${message.slice(0, 300)}`);
      if (!said.size) console.error(`[sync] ${id}: the project stays shut and this is tried again until it works. If the cause is gone and it stays shut, restart the server. To open it with its files as they are now, where some may be missing, old or cut short, delete ${file}`);
      said.add(cause);
    }
    const since = Date.now();
    let due = since + next;
    next = Math.min(next * 2, pauses.longest);
    return new Promise<void>((go) => {
      let timer = setTimeout(go, due - since);
      shut.giveUp = () => { gone = true; clearTimeout(timer); go(); };
      if (gone) shut.giveUp();
      shut.tryNow = () => {
        if (due <= since + pauses.asked) return;
        due = since + pauses.asked;
        clearTimeout(timer);
        timer = setTimeout(go, Math.max(0, due - Date.now()));
      };
    });
  };
  if (before !== undefined) await failed(before);
  let over = false;
  let tried = Infinity;
  for (;;) {
    try {
      await alone(id, async () => {
        for (;;) {
          try {
            while (!(await gitops.gitSettled(id, 1000))) if (gone) break; // it moves files of this project
            if (gone) { fs.rmSync(file, { force: true }); over = true; return; }
            // Also without the note: with a lock in the way nothing could be saved to the history.
            await gitops.dropStaleLocks(id);
            if (await gitops.removeLocks(id, locks, gitops.KILLED)) locks = [];
            if (fs.existsSync(file)) {
              tried = Date.now();
              await takeBackHeld(id, file);
            } else console.warn(`[sync] ${id}: the note of what was cut off is gone, so the project opens with its files as they are`);
          } catch (err) {
            if (!(err instanceof DamagedNote)) { locks.push(...gitops.locksOfTry(id, tried, err)); await failed(err); continue; }
            dropDamaged(id, file);
          }
          over = true;
          return;
        }
      });
      return;
    } catch (err) { // only from `alone` itself
      if (over) return;
      await failed(err);
      if (gone) { fs.rmSync(file, { force: true }); return; }
    }
  }
}

/** Synchronous up to the first wait: whoever comes next finds the project shut. */
async function takeBackLater(id: string, branch: string, file: string, alone: (id: string, run: () => Promise<void>) => Promise<void>, before?: unknown): Promise<void> {
  const shut: Shut = { message: GIT_AT_WORK };
  const finish = shutRewrite(id, branch, shut);
  if (before === undefined) console.warn(`[sync] ${id}: the server was stopped in a pull, merge or revert and its git is still running. The project opens once that git ends.`);
  try { await gitops.withRepoLock(id, () => keepTakingBack(id, file, shut, alone, before), true); } finally {
    if (!projectDeleted(id)) { recoverTyped(id); finishSaves(id); }
    finish();
  }
}

// Git failed under a running server and so did taking it back. The documents
// that are open stay held (rewriteUnderDocs): their typing is not lost and not
// said to be saved.
gitops.onCutOff((id, branch, file, err, locks) => {
  const shut: Shut = { message: STUCK };
  const finish = shutRewrite(id, branch, shut);
  return keepTakingBack(id, file, shut, (_id, run) => run(), err, locks).finally(finish);
});

/** A write to a file outside the editors can land between the commit and the merge; then both are done again. */
const ATTEMPTS = 3;

export async function pullIntoEditors(id: string, o: PullOptions): Promise<PullResult> {
  const tip = o.tip ?? await gitops.fetchTip(id, o.remoteBranch, o.url);
  return gitops.withRepoLock(id, async () => {
    if (o.still && !(await o.still())) return { kind: 'current' };
    for (let attempt = 1; ; attempt++) {
      let blocked = '';
      const done: { result?: PullResult; committed?: boolean } = {};
      await rewriteUnderDocs(id, 'main', async (open) => {
        const c = o.commit;
        done.committed = (await gitops.autoCommitHeld(id, 'main', c ? c.message : undefined, c ? c.author : undefined, !!c)).committed;
        const plan = await gitops.planMergeHeld(id, tip, gitops.mergeSource(o.remoteBranch, o.url), c ? c.author : undefined);
        if (plan.kind !== 'merge') { done.result = plan; return []; }
        const files = await gitops.uncommittedAmong(id, plan.changed);
        if (files.length && (!c || attempt === ATTEMPTS)) { done.result = { kind: 'uncommitted', files }; return []; }
        const comes = new Set(plan.changed.map(nameKey));
        if (files.length || [...open].some(([p, text]) => comes.has(nameKey(p)) && textOnDisk(id, p) !== text)) return [];
        try { await gitops.fastForwardHeld(id, plan.target, plan.changed); }
        catch (err) {
          if (gitops.IN_THE_WAY_RE.test(String((err as Error)?.message))) { blocked = String((err as Error).message).replace(/\s+/g, ' ').trim().slice(0, 300); return []; } // appeared since the look above
          throw err;
        }
        done.result = { kind: 'pulled', merged: plan.target !== tip };
        return plan.changed;
      });
      if (done.committed) notifyCommitted(id, 'main', o.push?.() ?? true);
      if (done.result) return done.result;
      if (attempt === ATTEMPTS) throw new PlainError(blocked ? `Git could not put the new commits in place, so nothing was changed: ${blocked}` : 'Files of this project keep changing. Try again in a moment.');
    }
  });
}

/** '' when absent, as an open document has it. */
function textOnDisk(id: string, rel: string): string {
  try { return docView(fs.readFileSync(safeJoin(branchDir(id, 'main'), rel), 'utf8')).text; } catch { return ''; }
}

/** Main takes the host's version; what the host lacks is saved as a branch
 *  `keepAs` first. Edits that cannot be committed stop it before anything moves. */
export async function resetEditorsToRemote(id: string, o: { remoteBranch: string; url: string; keepAs: string; message: string; author?: gitops.CommitAuthor }): Promise<{ changed: boolean; kept: string | null }> {
  gitops.forgetRemoteStatus(id);
  const tip = await gitops.fetchTip(id, o.remoteBranch, o.url);
  return gitops.withRepoLock(id, async () => {
    let result: { changed: boolean; kept: string | null } = { changed: false, kept: null };
    await rewriteUnderDocs(id, 'main', async () => {
      await gitops.autoCommitHeld(id, 'main', o.message, o.author);
      const before = await gitops.branchHead(id, 'main');
      result = await gitops.resetMainHeld(id, tip, o.keepAs);
      return gitops.changedBetween(id, before, tip);
    });
    return result;
  });
}

/** For a branch merge or a revert (gitops `around`): git's changes reach the
 *  open documents of `branch` as edits, and typing meanwhile stays.
 *  `checkpoint` commits what was typed since the caller's own commit. */
export const underDocs = (id: string, branch: string, checkpoint?: { message: string; author?: gitops.CommitAuthor }): gitops.Around => async (run) => {
  let out: Awaited<ReturnType<typeof run>>;
  await rewriteUnderDocs(id, branch, async () => {
    if (checkpoint) await gitops.autoCommitHeld(id, branch, checkpoint.message, checkpoint.author).catch(() => {});
    const before = await gitops.branchHead(id, branch);
    out = await run();
    return gitops.changedBetween(id, before, await gitops.branchHead(id, branch));
  });
  markTreeChanged(id, branch); // a caller that read before must read again, whichever file it writes
  return out!;
};

/**
 * Main follows another branch of the host from here on. What is typed while
 * the files change stays in the open documents. `record` stores the new link
 * under the same lock: a pull waiting for it must find it, or it merges the
 * old branch into the new one.
 *
 * `pushed` is main as the caller pushed it. What was typed or pulled since
 * goes to the branch main leaves, but only after the switch, because the host
 * may take its time and people wait. Until it is there it is the local branch
 * `late`; `latePush` says how that went.
 */
export async function switchEditorsTo(id: string, o: { from: string; to: string; url: string; pushed: string; keepAs: string; message: string; author?: gitops.CommitAuthor; record: () => Promise<unknown> }): Promise<{ changed: boolean; late: string | null }> {
  const tip = await gitops.fetchTip(id, o.to, o.url);
  let before = '';
  let result: { changed: boolean; kept: string | null } = { changed: false, kept: null };
  await gitops.withRepoLock(id, async () => {
    await rewriteUnderDocs(id, 'main', async () => {
      await gitops.autoCommitHeld(id, 'main', o.message, o.author);
      before = await gitops.branchHead(id, 'main');
      result = await gitops.resetMainHeld(id, tip, before === o.pushed ? null : o.keepAs);
      return gitops.changedBetween(id, before, tip);
    });
    await o.record();
  });
  const { changed, kept: late } = result;
  if (late) void pushLate(id, late, before, o.from, o.url);
  return { changed, late };
}

/** `stays`: the host has it, but the branch is in use here. `failed`: only the branch has it. */
export type LatePush = 'pushing' | 'pushed' | 'stays' | 'failed';
const latePushes = new Map<string, LatePush>();
const LATE_PUSH_KNOWN_MS = 10 * 60_000;

/** How the push of `late` went. After a restart the branch itself tells: it goes only once it is pushed. */
export async function latePush(id: string, late: string): Promise<LatePush> {
  return latePushes.get(`${id}\0${late}`) ?? (await gitops.isBranch(id, late) ? 'failed' : 'pushed');
}

async function pushLate(id: string, late: string, head: string, to: string, url: string): Promise<void> {
  const key = `${id}\0${late}`;
  latePushes.set(key, 'pushing');
  let state: LatePush = 'failed';
  try {
    await gitops.pushToRemote(id, to, url, late);
    state = 'stays';
    if (await removeUnused(id, late, head)) state = 'pushed';
  } catch (err) {
    console.warn(`[sync] ${id}: ${late} stays${state === 'failed' ? `, ${to} did not take it` : ''}: ${String((err as Error)?.message).slice(0, 300)}`);
  }
  latePushes.set(key, state);
  setTimeout(() => latePushes.delete(key), LATE_PUSH_KNOWN_MS).unref();
}

/** Removes a branch nobody has touched since `head`. Checked and removed in one
 *  hold: whoever opens it or writes to it meanwhile waits, and is then refused. */
async function removeUnused(id: string, branch: string, head: string): Promise<boolean> {
  let removed = false;
  await withBranchTypesetsClosed(id, branch, () => gitops.withRepoLock(id, () => rewriteUnderDocs(id, branch, async () => {
    if (branchOpen(id, branch) || (await listComments(id, branch)).length) return [];
    if (!head || await gitops.branchHead(id, branch) !== head || // '' also when git could not tell
      (await gitops.uncommittedPaths(id, branch)).length) return [];
    await gitops.deleteBranchHeld(id, branch);
    removed = true;
    return [];
  })));
  if (!removed) return false;
  markTreeChanged(id, branch);
  forgetPdfUrls(id, branch);
  forgetBranch(id, branch);
  await forgetBranchMarks(id, branch);
  await resetProjectOpenBranch(id, branch);
  return true;
}
