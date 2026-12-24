import fs from 'node:fs';
import path from 'node:path';
import * as gitops from './gitops.js';
import { branchOpen, docView, finishSaves, markTreeChanged, notifyCommitted, recoverTyped, rewriteUnderDocs } from './collab.js';
import { beginRewrite } from './rewriting.js';
import { branchDir, resetProjectOpenBranch } from './store.js';
import { listComments } from './comments.js';
import { forgetPdfUrls, withBranchTypesetsClosed } from './compile.js';
import { forgetBranch } from './activity.js';
import { forgetBranchMarks } from './since.js';
import { config } from './config.js';
import { replaceFileDurable } from './durable.js';
import { PlainError } from './sync-errors.js';
import { PROJECT_ID_RE, safeJoin } from './util.js';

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

/** Pulls git is moving files for right now, one file each, for finishPulls. In
 *  META_DIR: the compiler can write a project's .git, and this names commits
 *  the server checks out. */
const runningDir = path.join(config.metaRoot, 'running-pulls');

async function noted<T>(id: string, move: { from: string; target: string }, run: () => Promise<T>): Promise<T> {
  const file = path.join(runningDir, `${id}.json`);
  fs.mkdirSync(runningDir, { recursive: true });
  replaceFileDurable(file, JSON.stringify(move));
  try { return await run(); } finally { fs.rmSync(file, { force: true }); }
}

/** For the start, before anything reads or writes a checkout: a pull the server
 *  was killed in is taken back, and the next one does it again. `alone`
 *  runs its argument unless another server may be in the middle of it. A
 *  project whose git still runs after `wait` stays shut, as during any pull,
 *  until that git ends; the server starts without it. */
export async function finishPulls(alone: (id: string, run: () => Promise<void>) => Promise<void> = (_id, run) => run(), wait = 10_000): Promise<void> {
  let names: string[] = [];
  try { names = fs.readdirSync(runningDir).filter((f) => f.endsWith('.json')); } catch { return; }
  const until = Date.now() + wait; // for all of them: the server does not listen yet
  const late: string[] = [];
  for (const name of names) {
    const id = name.slice(0, -5);
    const file = path.join(runningDir, name);
    try {
      if (PROJECT_ID_RE.test(id) && fs.existsSync(branchDir(id, 'main'))) {
        await alone(id, async () => {
          if (await gitops.gitSettled(id, until - Date.now())) await gitops.withRepoLock(id, () => takeBackHeld(id, file));
          else late.push(id);
        });
        if (late.includes(id)) void takeBackLater(id, file, alone);
      } else fs.rmSync(file, { force: true });
    } catch (err) { console.error(`[sync] ${id}: could not take back a pull the server was stopped in: ${String((err as Error)?.message).slice(0, 300)}`); }
  }
}

async function takeBackHeld(id: string, file: string): Promise<void> {
  const { from, target } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (await gitops.undoFastForwardHeld(id, from, target)) console.log(`[sync] ${id}: took back a pull the server was stopped in; the next one brings it in`);
  fs.rmSync(file, { force: true });
}

/** Synchronous up to the first wait: whoever comes next finds the project shut. */
async function takeBackLater(id: string, file: string, alone: (id: string, run: () => Promise<void>) => Promise<void>): Promise<void> {
  const finish = beginRewrite(id, 'main', true);
  console.warn(`[sync] ${id}: the server was stopped in a pull and its git is still running. The project opens once that git ends.`);
  try {
    await gitops.withRepoLock(id, () => alone(id, async () => {
      while (!(await gitops.gitSettled(id, 60_000))) { /* it moves files of this project */ }
      await takeBackHeld(id, file);
    }));
  } catch (err) {
    console.error(`[sync] ${id}: could not take back a pull the server was stopped in: ${String((err as Error)?.message).slice(0, 300)}`);
  } finally {
    recoverTyped(id);
    finishSaves(id);
    finish();
  }
}

/** A write to a file outside the editors can land between the commit and the merge; then both are done again. */
const ATTEMPTS = 3;

export async function pullIntoEditors(id: string, o: PullOptions): Promise<PullResult> {
  const tip = o.tip ?? await gitops.fetchTip(id, o.remoteBranch, o.url);
  return gitops.withRepoLock(id, async () => {
    if (o.still && !(await o.still())) return { kind: 'current' };
    for (let attempt = 1; ; attempt++) {
      const done: { result?: PullResult; committed?: boolean } = {};
      await rewriteUnderDocs(id, 'main', async (open) => {
        const c = o.commit;
        done.committed = (await gitops.autoCommitHeld(id, 'main', c ? c.message : undefined, c ? c.author : undefined, !!c)).committed;
        const plan = await gitops.planMergeHeld(id, tip, gitops.mergeSource(o.remoteBranch, o.url), c ? c.author : undefined);
        if (plan.kind !== 'merge') { done.result = plan; return []; }
        const files = await gitops.uncommittedAmong(id, plan.changed);
        if (files.length && (!c || attempt === ATTEMPTS)) { done.result = { kind: 'uncommitted', files }; return []; }
        if (files.length || plan.changed.some((p) => open.has(p) && textOnDisk(id, p) !== open.get(p))) return [];
        try { await noted(id, plan, () => gitops.fastForwardHeld(id, plan.target, plan.changed)); }
        catch (err) {
          if (/would be overwritten|would lose untracked files/i.test(String((err as Error)?.message))) return []; // appeared since the look above
          throw err;
        }
        done.result = { kind: 'pulled', merged: plan.target !== tip };
        return plan.changed;
      });
      if (done.committed) notifyCommitted(id, 'main', o.push?.() ?? true);
      if (done.result) return done.result;
      if (attempt === ATTEMPTS) throw new PlainError('Files of this project keep changing. Try again in a moment.');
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
