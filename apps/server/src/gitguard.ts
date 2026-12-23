import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from './config.js';

/**
 * The compiler mounts DATA_DIR read-write, and every project's `.git` lives
 * there. Whatever runs in the compiler can therefore write a repository's
 * config and hooks, and git runs what those name (hooks, core.fsmonitor,
 * filter and diff drivers, credential helpers, ...) in this process's
 * container, which holds META_DIR. Two layers keep the app server's git from
 * doing that:
 *
 * - GIT_HARDENING goes on every git command line. Command-line config beats
 *   the repository's, and git hands it to the git processes it starts.
 * - assertGitSafe refuses a repository whose config holds a key outside
 *   CONFIG_KEYS, whose hooks folder holds an executable that is not a
 *   sample, or whose `.git` points anywhere but its own project's. Templated
 *   keys (filter.<driver>.clean, diff.<driver>.textconv, include.path,
 *   core.worktree, ...) cannot be pinned on the command line; this is what
 *   keeps them out.
 *
 * Only repositories under DATA_DIR are checked: nothing else is writable from
 * the compiler.
 */
export const GIT_HARDENING = [
  'core.hooksPath=/dev/null',
  'core.fsmonitor=false',
  'core.sshCommand=false',
  'core.pager=cat',
  'core.editor=true',
  'sequence.editor=true',
  'credential.helper=',
  'core.attributesFile=/dev/null',
  'commit.gpgSign=false',
  'tag.gpgSign=false',
  'log.showSignature=false',
  'core.askPass=true',
  'protocol.ext.allow=never',
] as const;

/** For simple-git's allowConfig: it refuses several of these keys unless named. */
export const GIT_HARDENING_KEYS = GIT_HARDENING.map((kv) => kv.slice(0, kv.indexOf('=')));

export function gitHardeningArgs(): string[] {
  return GIT_HARDENING.flatMap((kv) => ['-c', kv]);
}

/** Keys Aldine and git themselves write into a project's config: git init and
 *  clone, `remote set-url`, `branch -m`, and user.name/email. Names as
 *  `git config --list` prints them (section and key lower-cased). */
const CONFIG_KEYS: RegExp[] = [
  /^core\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|safecrlf|quotepath|checkstat|trustctime)$/,
  /^user\.(name|email)$/,
  /^remote\..+\.(url|pushurl|fetch|tagopt|prune|mirror)$/s,
  /^branch\..+\.(remote|merge|rebase|pushremote|description)$/s,
];

const configVerdicts = new Map<string, { stamp: string; issue: string | null }>();
/** Last time each folder and reason was logged: once a minute, not once ever. */
const logged = new Map<string, number>();
const LOG_EVERY_MS = 60_000;

function within(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent + path.sep);
}

function configIssue(file: string): string | null {
  let st: fs.Stats;
  try { st = fs.statSync(file); } catch { return null; }
  // ctime cannot be set back from user space, so a rewrite always misses the cache.
  const stamp = `${st.ino}:${st.size}:${st.ctimeMs}:${st.mtimeMs}`;
  const hit = configVerdicts.get(file);
  if (hit && hit.stamp === stamp) return hit.issue;
  // git parses the file the way git will read it; outside any repository, and
  // without includes, so parsing runs nothing the file names.
  const r = spawnSync('git', ['config', '--file', file, '--no-includes', '--null', '--list'], {
    cwd: os.tmpdir(),
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  let issue: string | null = null;
  if (r.status !== 0) issue = 'its config file cannot be read';
  else {
    for (const entry of r.stdout.split('\0')) {
      if (!entry) continue;
      const key = entry.split('\n', 1)[0];
      if (!CONFIG_KEYS.some((re) => re.test(key))) { issue = `its config sets ${JSON.stringify(key)}`; break; }
    }
  }
  // git that could not start or was killed says nothing about the file: refused now, asked again next time
  if (r.status !== null) configVerdicts.set(file, { stamp, issue });
  return issue;
}

function hooksIssue(hooksDir: string): string | null {
  let names: string[];
  try { names = fs.readdirSync(hooksDir); } catch { return null; }
  for (const name of names) {
    if (name.endsWith('.sample')) continue;
    try {
      const st = fs.statSync(path.join(hooksDir, name));
      if (st.isFile() && (st.mode & 0o111) !== 0) return `it has an executable hook, ${name}`;
    } catch { /* gone, or a dangling link: git cannot run it either */ }
  }
  return null;
}

/** Why git must not run in `dir`, or null. */
export function gitDirIssue(dir: string): string | null {
  // Real paths: git records a worktree's gitdir resolved, DATA_DIR may sit behind a link.
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
  const data = real(config.dataDir);
  let cur = real(dir);
  if (!within(cur, data)) return null;
  // The `.git` git would find from `dir`: GIT_CEILING_DIRECTORIES (config.ts) stops the search at DATA_DIR.
  let dotGit: string | null = null;
  for (;;) {
    const candidate = path.join(cur, '.git');
    try { fs.lstatSync(candidate); dotGit = candidate; break; } catch { /* keep climbing */ }
    if (cur === data) break;
    cur = path.dirname(cur);
  }
  if (!dotGit) return null;
  const top = path.dirname(dotGit);
  const st = fs.lstatSync(dotGit);
  let gitDir: string;
  let commonDir: string;
  if (st.isSymbolicLink()) return '.git is a symbolic link';
  if (st.isDirectory()) {
    gitDir = dotGit;
    if (fs.existsSync(path.join(gitDir, 'commondir'))) return '.git names another repository';
    commonDir = gitDir;
  } else {
    // A worktree: `.git` is a file naming <repo>/.git/worktrees/<name>, whose
    // commondir names <repo>/.git.
    const m = /^gitdir: (.+?)\r?\n?$/.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return '.git cannot be read';
    gitDir = real(path.resolve(top, m[1]));
    let common: string;
    try { common = fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim(); } catch { return '.git names a folder that is not a worktree'; }
    commonDir = real(path.resolve(gitDir, common));
    if (path.dirname(gitDir) !== path.join(commonDir, 'worktrees') || path.basename(commonDir) !== '.git' || !within(commonDir, data)) {
      return '.git names a folder that is not a worktree of a project';
    }
    // Only a branch folder, worktrees/<id>/<branch>, has a .git file, and only
    // for its own project: a rewritten one would show another project's history.
    const [kind, id, , ...deeper] = path.relative(data, top).split(path.sep);
    if (kind !== 'worktrees' || !id || deeper.length || commonDir !== path.join(data, 'projects', id, '.git')) return '.git names another project';
    let back = '';
    try { back = fs.readFileSync(path.join(gitDir, 'gitdir'), 'utf8').trim(); } catch { /* refused below */ }
    if (!back || real(path.resolve(gitDir, back)) !== dotGit) return '.git names another branch';
  }
  return configIssue(path.join(commonDir, 'config')) ?? hooksIssue(path.join(commonDir, 'hooks'));
}

/** Throws, and logs at most once a minute per folder and reason, when git must not run in `dir`. */
export function assertGitSafe(dir: string): void {
  const issue = gitDirIssue(dir);
  if (!issue) return;
  const rel = path.relative(config.dataDir, path.resolve(dir));
  const key = `${rel}\0${issue}`;
  const now = Date.now();
  if (now - (logged.get(key) ?? -Infinity) >= LOG_EVERY_MS) {
    logged.set(key, now);
    console.error(`[git] refusing to run git in ${rel}: ${issue}`);
  }
  throw new Error(`Refusing to run git in this project: ${issue}. Ask the server's operator to check the repository.`);
}
