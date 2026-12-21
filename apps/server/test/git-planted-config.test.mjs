/**
 * The compiler can write every project's .git. What it plants there must not
 * run when the app server's next git command does: an executable
 * .git/hooks/post-commit and a core.fsmonitor command each touch a marker
 * file if they run. An autosave commit, a branch's worktree commit and the
 * plumbing path all run with them in place. A config key outside the known
 * set, an executable hook and a .git file naming another folder each make the
 * server refuse to run git there; an ordinary project and a cloned one's
 * remote and branch keys do not.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-git-planted-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.AUTH_ENABLED;
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const marker = path.join(tmp, 'ran');
const ran = () => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '');
const sh = (args, cwd) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
const refusal = async (fn) => { try { await fn(); return ''; } catch (e) { return String(e.message); } };

try {
  const { initDb } = await import('../src/db/index.ts');
  await initDb();
  const store = await import('../src/store.ts');
  const gitops = await import('../src/gitops.ts');
  const { gitDirIssue, gitHardeningArgs } = await import('../src/gitguard.ts');
  const ident = { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@b', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@b' };
  const hardened = (args, cwd) => execFileSync('git', [...gitHardeningArgs(), ...args], { cwd, env: ident, stdio: ['ignore', 'pipe', 'pipe'] });

  const meta = await store.createProject('Planted');
  const dir = store.repoDir(meta.id);
  const gitDir = path.join(dir, '.git');
  eq(gitDirIssue(dir), null, 'a new project passes the check');

  // What the compiler could write: a hook and an fsmonitor command, each
  // touching the marker.
  const hook = path.join(gitDir, 'hooks', 'post-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\necho hook >> '${marker}'\n`, { mode: 0o755 });
  const fsmon = path.join(tmp, 'fsmonitor.sh');
  fs.writeFileSync(fsmon, `#!/bin/sh\necho fsmonitor >> '${marker}'\n`, { mode: 0o755 });

  // Without the check (a race between it and git), -c still keeps the hook from running.
  fs.writeFileSync(path.join(dir, 'main.tex'), 'changed\n');
  hardened(['commit', '-qam', 'direct'], dir);
  eq(ran(), '', 'the hardening flags keep a planted post-commit hook from running');
  sh(['config', 'core.fsmonitor', fsmon], dir);
  fs.writeFileSync(path.join(dir, 'main.tex'), 'changed again\n');
  hardened(['status', '--porcelain'], dir);
  hardened(['commit', '-qam', 'direct 2'], dir);
  eq(ran(), '', 'the hardening flags keep a planted core.fsmonitor from running');

  // The control: plain git does run both, so the test above means something.
  fs.writeFileSync(path.join(dir, 'main.tex'), 'control\n');
  sh(['commit', '-qam', 'control'], dir);
  check(ran().includes('fsmonitor') && ran().includes('hook'), `plain git runs both (control; got ${JSON.stringify(ran())})`);
  fs.rmSync(marker, { force: true });

  // The server's own paths: autosave, plumbing, archive. Each is refused and runs nothing.
  fs.writeFileSync(path.join(dir, 'main.tex'), 'autosave edit\n');
  const commitErr = await refusal(() => gitops.commitAll(meta.id, 'main', 'aldine: autosave'));
  check(/Refusing to run git in this project: its config sets "core\.fsmonitor"/.test(commitErr), `an autosave in a repository with core.fsmonitor is refused (got ${JSON.stringify(commitErr)})`);
  const archiveErr = await refusal(() => gitops.archiveZip(meta.id, 'main'));
  check(/Refusing to run git/.test(archiveErr), `git archive is refused too (got ${JSON.stringify(archiveErr)})`);
  const treeErr = await refusal(() => gitops.workingTreeId(meta.id, 'main'));
  check(/Refusing to run git/.test(treeErr), `the working-tree snapshot is refused too (got ${JSON.stringify(treeErr)})`);
  eq(ran(), '', 'nothing planted ran on the refused operations');

  // Hook only: refused by the check as well.
  sh(['config', '--unset', 'core.fsmonitor'], dir);
  const hookErr = await refusal(() => gitops.commitAll(meta.id, 'main', 'aldine: autosave'));
  check(/executable hook, post-commit/.test(hookErr), `an executable post-commit hook is refused (got ${JSON.stringify(hookErr)})`);
  fs.renameSync(hook, `${hook}.sample`);
  const ok = await gitops.commitAll(meta.id, 'main', 'aldine: autosave');
  check(ok.committed, 'with only a sample hook left the autosave commits');
  eq(ran(), '', 'and the renamed hook did not run');

  // Even if the check missed it (a race), an executable hook does not run on the server's commit.
  fs.renameSync(`${hook}.sample`, hook);
  fs.writeFileSync(path.join(dir, 'main.tex'), 'raced edit\n');
  hardened(['add', '-A'], dir);
  hardened(['commit', '-qm', 'raced'], dir);
  eq(ran(), '', 'a hook planted after the check still does not run');
  fs.rmSync(hook);

  // Keys a clone and Aldine write are accepted; anything else is refused.
  sh(['remote', 'add', 'origin', 'https://example.invalid/x.git'], dir);
  sh(['config', 'branch.main.remote', 'origin'], dir);
  sh(['config', 'branch.main.merge', 'refs/heads/main'], dir);
  eq(gitDirIssue(dir), null, 'remote.* and branch.* from a clone pass');
  for (const [key, value] of [['core.worktree', '/'], ['filter.x.clean', 'touch x'], ['include.path', '/tmp/x'], ['diff.x.textconv', 'touch x'], ['remote.origin.uploadpack', 'touch x'], ['core.gitProxy', 'touch x']]) {
    sh(['config', key, value], dir);
    const issue = gitDirIssue(dir) ?? '';
    check(issue.toLowerCase().includes(key.toLowerCase()), `${key} is refused (got ${JSON.stringify(issue)})`);
    sh(['config', '--unset', key], dir);
  }
  eq(gitDirIssue(dir), null, 'the repository is accepted again once the keys are gone');

  // A branch worktree: accepted as made; refused when its .git names another folder.
  sh(['branch', 'side'], dir);
  const wt = await gitops.ensureWorktree(meta.id, 'side');
  eq(gitDirIssue(wt), null, 'a branch worktree passes the check');
  fs.writeFileSync(path.join(wt, 'main.tex'), 'branch edit\n');
  const branchCommit = await gitops.commitAll(meta.id, 'side', 'aldine: autosave');
  check(branchCommit.committed, 'a branch autosave commits');
  const evil = path.join(wt, 'evil');
  fs.mkdirSync(evil);
  sh(['init', '-q', '--bare', evil], tmp);
  const dotGit = fs.readFileSync(path.join(wt, '.git'), 'utf8');
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${evil}\n`);
  check(/not a worktree/.test(gitDirIssue(wt) ?? ''), `a worktree whose .git names another folder is refused (got ${JSON.stringify(gitDirIssue(wt))})`);
  fs.writeFileSync(path.join(wt, '.git'), dotGit);
  eq(gitDirIssue(wt), null, 'restored, it passes');

  // A .git file naming another project's worktree is a real worktree, and still refused.
  const other = await store.createProject('Other');
  await gitops.createBranch(other.id, 'draft', 'main');
  const otherWt = store.branchDir(other.id, 'draft');
  const own = fs.readFileSync(path.join(wt, '.git'), 'utf8');
  fs.copyFileSync(path.join(otherWt, '.git'), path.join(wt, '.git'));
  eq(gitDirIssue(wt), '.git names another project', 'a branch pointed at another project');
  fs.writeFileSync(path.join(wt, '.git'), own);
  await gitops.createBranch(meta.id, 'second', 'main');
  fs.copyFileSync(path.join(store.branchDir(meta.id, 'second'), '.git'), path.join(wt, '.git'));
  eq(gitDirIssue(wt), '.git names another branch', 'a branch pointed at a sibling');
  fs.writeFileSync(path.join(wt, '.git'), own);
  fs.renameSync(path.join(dir, '.git'), path.join(dir, 'git-kept'));
  fs.copyFileSync(path.join(otherWt, '.git'), path.join(dir, '.git'));
  eq(gitDirIssue(dir), '.git names another project', 'main pointed at another project');
  fs.rmSync(path.join(dir, '.git'));
  fs.renameSync(path.join(dir, 'git-kept'), path.join(dir, '.git'));
  eq([gitDirIssue(wt), gitDirIssue(dir), gitDirIssue(otherWt)], [null, null, null], 'all restored, they pass');

  // A simple-git object built while the repository was clean and reused after
  // a filter driver was planted: the check runs before each command, not once.
  const reused = store.git(dir);
  await reused.status();
  const filter = path.join(tmp, 'filter.sh');
  fs.writeFileSync(filter, `#!/bin/sh\necho filter >> '${marker}'\ncat\n`, { mode: 0o755 });
  sh(['config', 'filter.x.clean', filter], dir);
  fs.writeFileSync(path.join(gitDir, 'info', 'attributes'), '* filter=x\n');
  fs.writeFileSync(path.join(dir, 'main.tex'), 'filtered edit\n');
  const reusedErr = await refusal(() => reused.add(['-A']));
  check(/its config sets "filter\.x\.clean"/.test(reusedErr), `a reused instance refuses once filter.x.clean appears (got ${JSON.stringify(reusedErr)})`);
  const plumbErr = await refusal(() => gitops.workingTreeId(meta.id, 'main'));
  check(/filter\.x\.clean/.test(plumbErr), `the plumbing path refuses it too (got ${JSON.stringify(plumbErr)})`);
  eq(ran(), '', 'the planted filter did not run');
  sh(['add', '-A'], dir);
  check(ran().includes('filter'), `plain git runs the filter (control; got ${JSON.stringify(ran())})`);
  fs.rmSync(marker, { force: true });
  sh(['config', '--unset', 'filter.x.clean'], dir);
  fs.rmSync(path.join(gitDir, 'info', 'attributes'));
  await reused.status();
  eq(ran(), '', 'the same instance works again once the filter is gone');

  eq(ran(), '', 'nothing planted ran at any point');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('git-planted-config: ok');
process.exit(0);
