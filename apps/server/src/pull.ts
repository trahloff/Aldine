import fs from 'node:fs';
import * as gitops from './gitops.js';
import { docView, notifyCommitted, rewriteUnderDocs } from './collab.js';
import { branchDir } from './store.js';
import { safeJoin } from './util.js';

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
}

/** A write to a file outside the editors can land between the commit and the merge; then both are done again. */
const ATTEMPTS = 3;

export function pullIntoEditors(id: string, o: PullOptions): Promise<PullResult> {
  return gitops.withRepoLock(id, async () => {
    if (o.still && !(await o.still())) return { kind: 'current' };
    const tip = o.tip ?? await gitops.fetchTipHeld(id, o.remoteBranch, o.url);
    for (let attempt = 1; ; attempt++) {
      const done: { result?: PullResult; committed?: boolean } = {};
      await rewriteUnderDocs(id, 'main', async (open) => {
        const c = o.commit;
        done.committed = (await gitops.autoCommitHeld(id, 'main', c ? c.message : undefined, c ? c.author : undefined, !!c)).committed;
        const plan = await gitops.planMergeHeld(id, tip, gitops.mergeSource(o.remoteBranch, o.url));
        if (plan.kind !== 'merge') { done.result = plan; return []; }
        const files = await gitops.uncommittedAmong(id, plan.changed);
        if (files.length && (!c || attempt === ATTEMPTS)) { done.result = { kind: 'uncommitted', files }; return []; }
        if (files.length || plan.changed.some((p) => open.has(p) && textOnDisk(id, p) !== open.get(p))) return [];
        await gitops.fastForwardHeld(id, plan.target);
        done.result = { kind: 'pulled', merged: plan.target !== tip };
        return plan.changed;
      });
      if (done.committed) notifyCommitted(id, 'main');
      if (done.result) return done.result;
      if (attempt === ATTEMPTS) throw new Error('files of the project keep changing; try again in a moment');
    }
  });
}

/** '' when absent, as an open document has it. */
function textOnDisk(id: string, rel: string): string {
  try { return docView(fs.readFileSync(safeJoin(branchDir(id, 'main'), rel), 'utf8')).text; } catch { return ''; }
}

/** Main takes the host's version; what the host lacks is saved as a branch
 *  `keepAs` first. Edits that cannot be committed stop it before anything moves. */
export function resetEditorsToRemote(id: string, o: { remoteBranch: string; url: string; keepAs: string; message: string; author?: gitops.CommitAuthor }): Promise<{ changed: boolean; kept: string | null }> {
  gitops.forgetRemoteStatus(id);
  return gitops.withRepoLock(id, async () => {
    const tip = await gitops.fetchTipHeld(id, o.remoteBranch, o.url);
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
