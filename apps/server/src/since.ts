import * as gitops from './gitops.js';
import * as comments from './comments.js';
import { pubFull } from './auth.js';
import { roleOf } from './authz.js';
import { db } from './db/index.js';
import type { Comment, ProjectMeta } from './db/types.js';
import { confirmedAddresses } from './invites.js';
import { git, listProjects, repoDir } from './store.js';
import { BRANCH_RE, isHiddenPath } from './util.js';

/**
 * What others changed on a branch since a commit (docs/SINCE_LAST_VISIT.md):
 * for a person, since they last looked; for an assistant, since a commit it
 * names. Reads only: no flush, no commit, no repo lock.
 */

/** Commits read per answer; past it the counts are a floor (`capped`). */
export const SINCE_SCAN = 1000;
/** Files one answer lists; `fileCount` is the full count. */
export const SINCE_FILES = 200;
const SINCE_COMMENTS = 50;
/** A file past this on either side is named, not compared. */
export const SINCE_FILE_BYTES = 1024 * 1024;
const SHA = /^[0-9a-f]{40}$/;
/** As the History panel folds them (apps/web/src/util/history.ts). */
const SITTING_GAP_MS = 30 * 60_000;

/** A combined commit's co-author label for an assistant (gitops
 *  combinedAuthors): "ChatGPT (for Ada)". */
export const ASSISTANT_LABEL = /^(.*?) \(for (.+)\)$/;
/** History never shows an address: On-behalf-of falls back to the account's email. */
export const noEmail = (name: string) => (name.includes('@') ? name.slice(0, name.indexOf('@')).trim() : name.trim());

export interface CommitPerson { name: string; email: string }
export interface CommitAssistant { client: string; for: string }
/** Everyone a commit names. Both empty: Aldine's own, or a save whose names were lost. */
export interface CommitPeople { people: CommitPerson[]; assistants: CommitAssistant[] }
export const assistantLabel = (a: CommitAssistant): string => (a.for ? `${a.client} (for ${noEmail(a.for)})` : a.client);

export interface SinceChange {
  hash: string;
  date: string;
  subject: string;
  people: string[];
  assistants: string[];
  files: string[];
  /** Autosaves this stands for, when it is more than one. */
  saves?: number;
}
export type SinceStatus = 'added' | 'modified' | 'deleted' | 'renamed';
export interface SinceFile {
  path: string;
  /** Its earlier name, for a rename. */
  from?: string;
  status: SinceStatus;
  people: string[];
  assistants: string[];
  /** The newest of their changes to it; absent when no commit read tells. */
  date?: string;
  /** The caller changed it too, so its difference holds their edits as well. */
  mixed?: true;
}
export interface Since {
  /** `rewritten`: the commit is no longer in the branch's history, so the
   *  files are compared without names. `gone`: it is not in the project. */
  state: 'ok' | 'rewritten' | 'gone';
  base: string;
  head: string;
  /** Changes as History counts them: autosaves of one sitting are one. */
  count: number;
  changes: SinceChange[];
  people: string[];
  assistants: string[];
  files: SinceFile[];
  fileCount: number;
  capped: boolean;
}

/** A path as `git log --name-only` prints it: C-quoted when it holds a quote,
 *  a backslash or a control character (core.quotePath is off). */
function unquoted(line: string): string {
  if (!line.startsWith('"') || !line.endsWith('"') || line.length < 2) return line;
  const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', v: '\v', f: '\f' };
  return line.slice(1, -1).replace(/\\([0-7]{3}|.)/g, (_, c: string) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : map[c] ?? c));
}

function peopleOf(author: string, email: string, requester: string, client: string, coAuthors: string): CommitPeople {
  const out: CommitPeople = { people: [], assistants: [] };
  const add = (name: string, address: string) => {
    const label = ASSISTANT_LABEL.exec(name);
    if (label && address === 'assistant@aldine.local') out.assistants.push({ client: label[1], for: label[2] });
    else if (gitops.isAgentAuthor(name)) out.assistants.push({ client: gitops.AGENT_COMMIT_AUTHOR, for: '' });
    else if (name && name !== 'Aldine') out.people.push({ name, email: address.toLowerCase() });
  };
  if (gitops.isAgentAuthor(author)) out.assistants.push({ client: gitops.clientOf(client, author) || gitops.AGENT_COMMIT_AUTHOR, for: requester.trim() });
  else add(author, email);
  for (const v of coAuthors.split('\x1f')) {
    const m = /^(.*?)\s*<([^>]*)>\s*$/.exec(v.trim());
    if (m) add(m[1], m[2]); else if (v.trim()) add(v.trim(), '');
  }
  return out;
}

/** The branch as "nothing changed": what a first look and an unknown branch get. */
const nothing = (base: string, head: string): Since => ({ state: 'ok', base, head, count: 0, changes: [], people: [], assistants: [], files: [], fileCount: 0, capped: false });

const uniq = (list: string[]) => [...new Set(list.filter(Boolean))];

/**
 * What changed on `branch` between `base` and its head, without what
 * `others` leaves out: it gets everyone a commit names and returns those who
 * are not the caller, or null when the commit is the caller's alone or says
 * nothing about anyone the caller asked for.
 */
export async function changedSince(id: string, branch: string, base: string, others: (who: CommitPeople) => CommitPeople | null): Promise<Since> {
  if (!SHA.test(base)) throw new Error('bad commit hash');
  if (!BRANCH_RE.test(branch) || branch.includes('..')) throw new Error('bad branch name');
  const head = await gitops.branchHead(id, branch);
  if (!head) throw new Error(`invalid reference: ${branch}`);
  if (head === base) return nothing(base, head);
  const g = git(repoDir(id));
  const there = await g.raw(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]).then((s) => SHA.test(s.trim()), () => false);
  if (!there) return { ...nothing(base, head), state: 'gone' };

  // The trees, so an edit that was taken back is no change.
  const raw = (await g.raw(['diff', '--name-status', '-M', '-z', '--no-ext-diff', base, head, '--'])).split('\0');
  const net: Array<{ path: string; from?: string; status: SinceStatus }> = [];
  for (let i = 0; i < raw.length && raw[i];) {
    const code = raw[i][0];
    if (code === 'R' || code === 'C') { net.push({ path: raw[i + 2], from: raw[i + 1], status: code === 'R' ? 'renamed' : 'added' }); i += 3; continue; }
    net.push({ path: raw[i + 1], status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified' });
    i += 2;
  }
  const shown = net.filter((f) => !isHiddenPath(f.path)).map((f) => (f.status === 'added' ? { path: f.path, status: f.status } : f));
  if (!shown.length) return nothing(base, head);

  if (!(await gitops.isAncestor(id, base, head))) {
    return {
      ...nothing(base, head), state: 'rewritten', fileCount: shown.length,
      files: shown.slice(0, SINCE_FILES).map((f) => ({ ...f, people: [], assistants: [] })),
    };
  }

  // A merge names only the files that differ from both sides: what it brought
  // in is on the commits it brought. NUL between fields as in gitops.log().
  const log = (await g.raw(['-c', 'core.quotePath=false', 'log', `${base}..${head}`, `--max-count=${SINCE_SCAN + 1}`, '-M', '--name-status', '--diff-merges=combined',
    `--format=%x00%H%x00%aI%x00%an%x00%ae%x00%P%x00${gitops.REQUESTER_FORMAT}%x00${gitops.CLIENT_FORMAT}%x00${gitops.COAUTHOR_FORMAT}%x00%s`, '--'])).split('\0');
  const touched = new Map<string, { people: Set<string>; assistants: Set<string>; date: string }>();
  const mine = new Set<string>();
  /** A file's name at the point of the walk (newest first) to its name now. */
  const now = new Map<string, string>();
  const changes: SinceChange[] = [];
  const people: string[] = [], assistants: string[] = [];
  let read = 0;
  let last = 0;
  for (let i = 1; i + 8 < log.length && read <= SINCE_SCAN; i += 9) {
    if (++read > SINCE_SCAN) break;
    const [hash, date, author, email, parents, requester, client, co, rest] = log.slice(i, i + 9);
    const lines = rest.split('\n');
    const files: string[] = [];
    for (const l of lines.slice(1)) {
      const [code, ...names] = l.split('\t');
      if (!names.length) continue;
      const to = unquoted(names[names.length - 1]);
      const final = now.get(to) ?? to;
      if (code[0] === 'R' && names.length === 2) now.set(unquoted(names[0]), final);
      if (!isHiddenPath(final)) files.push(final);
    }
    if (!files.length) continue;
    const all = peopleOf(author, email, requester, client, co);
    const who = others(all);
    if (all.people.length + all.assistants.length > (who ? who.people.length + who.assistants.length : 0)) for (const f of files) mine.add(f);
    if (!who) continue;
    const names = uniq(who.people.map((p) => noEmail(p.name)));
    const via = uniq(who.assistants.map(assistantLabel));
    people.push(...names); assistants.push(...via);
    for (const f of files) {
      const t = touched.get(f) ?? { people: new Set<string>(), assistants: new Set<string>(), date };
      for (const n of names) t.people.add(n);
      for (const n of via) t.assistants.add(n);
      touched.set(f, t);
    }
    if (parents.split(' ').filter(Boolean).length > 1) continue;
    const at = Date.parse(date);
    const autosave = gitops.AUTOSAVE_SUBJECT.test(lines[0]);
    const prev = changes[changes.length - 1];
    if (autosave && prev && gitops.AUTOSAVE_SUBJECT.test(prev.subject) && Math.abs(last - at) <= SITTING_GAP_MS) {
      prev.people = uniq([...prev.people, ...names]);
      prev.assistants = uniq([...prev.assistants, ...via]);
      prev.files = uniq([...prev.files, ...files]);
      prev.saves = (prev.saves ?? 1) + 1;
    } else changes.push({ hash, date, subject: lines[0], people: names, assistants: via, files });
    last = at;
  }
  const capped = read > SINCE_SCAN;
  const files: SinceFile[] = [];
  for (const f of shown) {
    const t = touched.get(f.path) ?? (f.from ? touched.get(f.from) : undefined);
    // past the scan nobody can tell whose a file is, so it is listed without a name
    if (!t && !capped) continue;
    if (!t && mine.has(f.path)) continue;
    files.push({
      ...f, people: [...(t?.people ?? [])], assistants: [...(t?.assistants ?? [])],
      ...(t ? { date: t.date } : {}), ...(mine.has(f.path) || (f.from && mine.has(f.from)) ? { mixed: true as const } : {}),
    });
  }
  if (!files.length) return nothing(base, head);
  return {
    state: 'ok', base, head, count: Math.max(changes.length, 1), changes, people: uniq(people), assistants: uniq(assistants),
    files: files.slice(0, SINCE_FILES), fileCount: files.length, capped,
  };
}

export interface FileDiff { patch: string; /** Not compared: too large, not text, or a name git's answer could not carry (not UTF-8). */ large?: true; binary?: true; unnamed?: true }

/** One file's difference between two commits, as a unified patch. */
export async function fileDiff(id: string, base: string, head: string, rel: string, from?: string): Promise<FileDiff> {
  if (!SHA.test(base) || !SHA.test(head)) throw new Error('bad commit hash');
  const paths = from && from !== rel ? [from, rel] : [rel];
  if (paths.some((p) => !p || isHiddenPath(p))) throw new Error('bad path');
  const g = git(repoDir(id));
  let found = false;
  for (const [rev, p] of [[base, paths[0]], [head, rel]]) {
    // `ls-tree -l` prints the size without reading the file
    const entry = (await g.raw(['--literal-pathspecs', 'ls-tree', '-l', '-z', '--full-tree', rev, '--', p])).split('\0')[0];
    if (!entry) continue;
    found = true;
    // a folder's patch would be everything in it, a submodule's is no text
    if (entry.split(' ')[1] !== 'blob' || entry.slice(entry.indexOf('\t') + 1) !== p) return { patch: '', binary: true };
    const size = Number(entry.slice(0, Math.max(0, entry.indexOf('\t'))).trim().split(/\s+/)[3]);
    if (size > SINCE_FILE_BYTES) return { patch: '', large: true };
  }
  if (!found) return { patch: '', unnamed: true };
  const patch = await g.raw(['--literal-pathspecs', '-c', 'core.quotePath=false', 'diff', '-M', '--no-color', '--no-ext-diff', '--no-textconv', base, head, '--', ...paths]);
  if (/^Binary files .* differ$/m.test(patch) && !/^@@ /m.test(patch)) return { patch: '', binary: true };
  return { patch };
}

// ---------- a person's own mark ----------

/** Whom the marks are for: an account, never a guest. */
export interface Looker { id: string; name: string; email: string | null; emailPending?: true; emails?: string[]; commitEmail?: string }

/** `:` is in no branch name, so the row is never one of the review marks. */
export const sinceKey = (branch: string): string => `since:${branch}`;

/** Whether a commit identity is this account's: one of its own addresses, or
 *  its name with the address Aldine makes from it. */
export function isSamePerson(me: Looker, p: CommitPerson): boolean {
  const own = [...confirmedAddresses(me), ...(me.commitEmail ? [me.commitEmail.toLowerCase()] : [])];
  if (p.email && own.includes(p.email)) return true;
  return gitops.sameGitName(me.name, p.name) && p.email === gitops.authorEmail(me.name);
}

/** Unnamed commits are left out: such a save may be the person's own. */
const exceptPerson = (me: Looker) => (who: CommitPeople): CommitPeople | null => {
  const people = who.people.filter((p) => !isSamePerson(me, p));
  return people.length || who.assistants.length ? { people, assistants: who.assistants } : null;
};

export interface SinceComment {
  /** The thread's id. */
  id: string;
  kind: 'comment' | 'reply' | 'question' | 'decision';
  author: string;
  at: string;
  text: string;
  file?: string;
  branch: string;
}
export interface SinceVisit extends Since {
  /** No mark yet: nothing to report. */
  first: boolean;
  /** When the person last looked. */
  since: string | null;
  /** The server's time before anything was read: what `seen` carries back. */
  asOf: string;
  comments: SinceComment[];
  commentCounts: { comments: number; decisions: number };
}

/** Comments, replies, and decisions asked or taken after `at` that are not `mine`, newest first. */
export function commentsSince(threads: Comment[], at: string, mine: (by: { author: string; authorId?: string }) => boolean): SinceComment[] {
  const out: SinceComment[] = [];
  const t = Date.parse(at);
  if (Number.isNaN(t)) return out;
  const fresh = (iso: string) => Date.parse(iso) > t;
  const text = (s: string) => (s.length > 300 ? `${s.slice(0, 299).trimEnd()}…` : s);
  for (const c of threads) {
    const where = { id: c.id, branch: c.branch, ...(c.decision?.project ? {} : { file: c.file }) };
    if (!mine(c) && fresh(c.createdAt)) {
      out.push({ ...where, kind: c.decision ? 'question' : 'comment', author: noEmail(c.author), at: c.createdAt, text: text(c.decision?.question ?? c.body) });
    }
    // an answer to a decision is kept as a reply too, for older releases
    for (const r of c.replies) if (!r.answer && !mine(r) && fresh(r.createdAt)) out.push({ ...where, kind: 'reply', author: noEmail(r.author), at: r.createdAt, text: text(r.body) });
    const a = c.decision?.answer;
    if (a && !mine({ author: a.by, authorId: a.byId }) && fresh(a.at)) out.push({ ...where, kind: 'decision', author: noEmail(a.by), at: a.at, text: text(`${c.decision!.question} ${a.text}`) });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export async function sinceVisit(id: string, branch: string, me: Looker): Promise<SinceVisit> {
  const asOf = new Date().toISOString();
  const mark = await db().getProjectVisit(me.id, id, sinceKey(branch));
  if (!mark) {
    const head = await gitops.branchHead(id, branch);
    if (!head) throw new Error(`invalid reference: ${branch}`);
    return { ...nothing(head, head), first: true, since: null, asOf, comments: [], commentCounts: { comments: 0, decisions: 0 } };
  }
  const [changed, threads] = await Promise.all([changedSince(id, branch, mark.head, exceptPerson(me)), comments.threadsOn(id, branch)]);
  const fresh = commentsSince(threads, mark.at, (by) => by.authorId === me.id);
  const decisions = fresh.filter((c) => c.kind === 'question' || c.kind === 'decision').length;
  return { ...changed, first: false, since: mark.at, asOf, comments: fresh.slice(0, SINCE_COMMENTS), commentCounts: { comments: fresh.length - decisions, decisions } };
}

/**
 * Move the person's mark to `at.head`, or to the branch's head now. A head
 * that is not on the branch is refused, and one behind the mark leaves it: a
 * second tab or device with an older answer never brings changes back.
 */
export async function markLooked(id: string, branch: string, userId: string, at: { head: string; asOf: string } | null): Promise<boolean> {
  const now = new Date().toISOString();
  const tip = await gitops.branchHead(id, branch);
  if (!tip) return false;
  if (at && at.head !== tip && !(await gitops.isAncestor(id, at.head, tip))) return false;
  let head = at?.head ?? tip;
  let time = at && Date.parse(at.asOf) < Date.parse(now) ? new Date(Date.parse(at.asOf)).toISOString() : now;
  const prev = await db().getProjectVisit(userId, id, sinceKey(branch));
  if (prev) {
    if (prev.head !== head && await gitops.isAncestor(id, head, prev.head) && await gitops.isAncestor(id, prev.head, tip)) head = prev.head;
    if (Date.parse(prev.at) > Date.parse(time)) time = prev.at;
  }
  await db().setProjectVisit({ userId, projectId: id, branch: sinceKey(branch), head, at: time, promptedHead: null });
  return true;
}

/** Everyone's marks on a branch that was deleted: another one may take its name. */
export const forgetBranchMarks = (id: string, branch: string): Promise<void> => db().deleteProjectVisitsAt(id, sinceKey(branch));

/** Remove the marks of everyone who can no longer open the project. */
export async function pruneMarks(meta: ProjectMeta): Promise<void> {
  for (const userId of await db().listProjectVisitors(meta.id)) {
    const u = await db().getUser(userId);
    if (!u || roleOf(meta, await pubFull(u)) === null) await db().deleteProjectVisitsOf(userId, meta.id);
  }
}

/** pruneMarks for every project: a share link's expiry reaches no route. */
export async function pruneAllMarks(): Promise<void> {
  for (const m of await listProjects()) await pruneMarks(m);
}
