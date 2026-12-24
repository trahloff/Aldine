import * as gitops from './gitops.js';
import * as comments from './comments.js';
import { pubFull } from './auth.js';
import { roleOf } from './authz.js';
import { db } from './db/index.js';
import type { Comment, ProjectMeta } from './db/types.js';
import { confirmedAddresses } from './invites.js';
import { isOpen } from './decisions.js';
import { earlierNamesHere } from './people.js';
import { MARKS_FILE } from './presubmission-marks.js';
import { VERIFIED_FILE } from './refcheck.js';
import { git, listProjects, readMeta, repoDir } from './store.js';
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
/** Names one file, one change and the whole answer carry; the rest are a number. */
const SINCE_NAMES = 20;
const SINCE_NAME_LENGTH = 100;
/** Output of the history read; a longer one counts as `capped`. */
const SINCE_LOG_BYTES = 32 * 1024 * 1024;
/** A save without names this close to a sign of the person may be their own. */
const OWN_SAVE_MS = 60 * 60_000;
/** Files Aldine writes itself, wherever they are; the project's Zotero export is one too. */
const ALDINE_FILES = new Set(['aldine-response.sty', 'aldine-results.sty', VERIFIED_FILE, MARKS_FILE]);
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
  /** People and assistants beyond the names listed, at least. */
  more?: number;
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
  more?: number;
  /** Some of it names nobody. */
  unnamed?: true;
  /** The newest of their changes to it; absent when no commit read tells. */
  date?: string;
  /** The caller changed it too, so its difference holds their edits as well. */
  mixed?: true;
  /** Written by Aldine itself. */
  generated?: true;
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
  more?: number;
  /** Some of it names nobody: a save whose names were lost. */
  unnamed?: true;
  /** All of it names nobody and was saved around a time the caller was there. */
  maybeYours?: true;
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

/** The addresses assistants' commits carry, the one from before 1.25 included. */
const ASSISTANT_ADDRESSES = [gitops.AGENT_COMMIT_AUTHOR, gitops.LEGACY_AGENT_COMMIT_AUTHOR].map(gitops.authorEmail);

function peopleOf(author: string, email: string, requester: string, client: string, coAuthors: string): CommitPeople {
  const out: CommitPeople = { people: [], assistants: [] };
  const add = (name: string, address: string) => {
    const label = ASSISTANT_LABEL.exec(name);
    if (label && ASSISTANT_ADDRESSES.includes(address)) out.assistants.push({ client: label[1], for: label[2] });
    // the name alone is not enough: an account may be called Claude
    else if (gitops.isAgentAuthor(name) && ASSISTANT_ADDRESSES.includes(address)) out.assistants.push({ client: gitops.AGENT_COMMIT_AUTHOR, for: '' });
    else if (address.toLowerCase() === gitops.CLAUDE_CODE_ADDRESS) out.assistants.push({ client: 'Claude', for: '' });
    else if (name && name !== 'Aldine') out.people.push({ name, email: address.toLowerCase() });
  };
  if (gitops.isAgentAuthor(author) && (ASSISTANT_ADDRESSES.includes(email) || requester.trim() || client.trim())) out.assistants.push({ client: gitops.clientOf(client, author) || gitops.AGENT_COMMIT_AUTHOR, for: requester.trim() });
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

export interface Whose {
  /** Everyone a commit names without the caller; null when it is the caller's alone. */
  others(who: CommitPeople, date: string): CommitPeople | null;
  /** The caller was there at this time: a save around it that names nobody may be theirs (`maybeYours`). */
  seenAt?: string;
}

/** Names of an answer: each once, the first SINCE_NAMES of them. */
class Names {
  private list = new Set<string>();
  /** Names not kept, at least. */
  more = 0;
  add(names: string[], more = 0): void {
    let left = more;
    for (const n of names) if (!this.list.has(n)) { if (this.list.size < SINCE_NAMES) this.list.add(n); else left++; }
    this.more = Math.max(this.more, left);
  }
  get names(): string[] { return [...this.list]; }
}
const short = (name: string) => (name.length > SINCE_NAME_LENGTH ? `${name.slice(0, SINCE_NAME_LENGTH - 1)}…` : name);

/**
 * What others changed on `branch` between `base` and its head. A file that
 * differs is left out only when the caller changed it and nobody else did:
 * everything else is listed, without a name when no commit tells whose it is.
 */
export async function changedSince(id: string, branch: string, base: string, whose: Whose): Promise<Since> {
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
  // Moved to or from a name Aldine hides: gone from the project, or new in it.
  const all = net.flatMap((f): typeof net => {
    const from = f.from !== undefined && !isHiddenPath(f.from) ? f.from : undefined;
    if (isHiddenPath(f.path)) return f.status === 'renamed' && from !== undefined ? [{ path: from, status: 'deleted' }] : [];
    return [f.status === 'added' || f.status === 'renamed' && from === undefined ? { path: f.path, status: 'added' } : f];
  });
  if (!all.length) return nothing(base, head);
  const bib = await readMeta(id).then((m) => m.zotero?.bibFile, () => undefined);
  const generated = (p: string) => ALDINE_FILES.has(p.slice(p.lastIndexOf('/') + 1)) || p === bib;
  // Aldine's own files last: what people and assistants wrote is what the reader came for.
  const shown = [...all.filter((f) => !generated(f.path)), ...all.filter((f) => generated(f.path)).map((f) => ({ ...f, generated: true as const }))];

  if (!(await gitops.isAncestor(id, base, head))) {
    return {
      ...nothing(base, head), state: 'rewritten', fileCount: shown.length,
      files: shown.slice(0, SINCE_FILES).map((f) => ({ ...f, people: [], assistants: [] })),
    };
  }

  // A merge names only the files that differ from both sides: what it brought
  // in is on the commits it brought. NUL between fields as in gitops.log().
  const read = await gitops.gitHead(repoDir(id), ['-c', 'core.quotePath=false', 'log', `${base}..${head}`, `--max-count=${SINCE_SCAN + 1}`, '-M', '--name-status', '--diff-merges=combined',
    `--format=%x00%H%x00%aI%x00%an%x00%ae%x00%cn%x00%P%x00${gitops.REQUESTER_FORMAT}%x00${gitops.CLIENT_FORMAT}%x00${gitops.COAUTHOR_FORMAT}%x00${gitops.CONFLICT_FORMAT}%x00%s`, '--'], SINCE_LOG_BYTES);
  const log = read.out.split('\0');
  let records = Math.floor((log.length - 1) / 11);
  // cut inside a record: its file list may be short
  if (read.cut) records = Math.max(0, records - 1);
  const capped = read.cut || records > SINCE_SCAN;
  const commits = Array.from({ length: Math.min(records, SINCE_SCAN) }, (_, i) => {
    const [hash, date, author, email, committer, parents, requester, client, co, conflicts, rest] = log.slice(1 + i * 11, 12 + i * 11);
    const all = peopleOf(author, email, requester, client, co);
    const named = all.people.length + all.assistants.length;
    const who = whose.others(all, date);
    return {
      hash, date, at: Date.parse(date), lines: rest.split('\n'), conflicts: gitops.conflictsKept(conflicts), merge: parents.split(' ').filter(Boolean).length > 1, byAldine: committer === 'Aldine', named, who,
      own: named > (who ? who.people.length + who.assistants.length : 0),
    };
  });
  const seen = whose.seenAt === undefined ? null : [Date.parse(whose.seenAt), ...commits.filter((c) => c.own).map((c) => c.at)];
  const mayBeOwn = (at: number) => !!seen?.some((t) => Math.abs(at - t) <= OWN_SAVE_MS);

  interface Touch { people: Names; assistants: Names; date: string; unnamed: boolean; theirs: boolean }
  const newTouch = (date: string): Touch => ({ people: new Names(), assistants: new Names(), date, unnamed: false, theirs: false });
  const touched = new Map<string, Touch>();
  /** By a merge Aldine made or nobody signed. It holds no text of its own, so it counts where no other commit does; a file it kept a conflict in is its author's change. */
  const merged = new Map<string, Touch>();
  const mine = new Set<string>();
  /** A file's name at the point of the walk (newest first) to its name now, or the last one it had. */
  const now = new Map<string, string>();
  const changes: SinceChange[] = [];
  const people = new Names(), assistants = new Names();
  const mergers = { people: new Names(), assistants: new Names(), others: 0, own: 0 };
  let unnamed = false;
  let last = 0;
  for (const c of commits) {
    const files: string[] = [];
    for (const l of c.lines.slice(1)) {
      const [code, ...names] = l.split('\t');
      if (!names.length) continue;
      const to = unquoted(names[names.length - 1]);
      const final = now.get(to) ?? to;
      if (code[0] === 'R' && names.length === 2) now.set(unquoted(names[0]), final);
      // by its last name even when that is hidden: the list has it as deleted
      if (names.some((n) => !isHiddenPath(unquoted(n)))) files.push(final);
    }
    // git names a file here only when it differs from both sides
    const kept = new Set(c.merge ? c.conflicts.filter((p) => !isHiddenPath(p)).map((p) => now.get(p) ?? p) : []);
    for (const p of kept) if (!files.includes(p)) files.push(p);
    const everyone = uniq((c.who?.people ?? []).map((p) => short(noEmail(p.name))));
    const names = everyone.slice(0, SINCE_NAMES), more = everyone.length - names.length;
    const via = uniq((c.who?.assistants ?? []).map((a) => short(assistantLabel(a)))).slice(0, SINCE_NAMES);
    if (c.merge) {
      if (c.who && c.named) { mergers.others++; mergers.people.add(names, more); mergers.assistants.add(via); } else if (c.own) mergers.own++;
    }
    if (!files.length) continue;
    if (c.own) for (const f of files) mine.add(f);
    if (!c.who && c.named) continue;
    const clean = c.merge && (c.byAldine || !c.named);
    for (const f of files) {
      const by = clean && !kept.has(f) ? merged : touched;
      let t = by.get(f);
      if (!t) by.set(f, t = newTouch(c.date));
      t.people.add(names, more);
      t.assistants.add(via);
      if (!c.named) t.unnamed = true;
      if (c.named || !mayBeOwn(c.at)) t.theirs = true;
    }
    if (clean && !kept.size) continue;
    if (!c.named) unnamed = true;
    people.add(names, more); assistants.add(via);
    if (c.merge) continue;
    const autosave = gitops.AUTOSAVE_SUBJECT.test(c.lines[0]);
    const prev = changes[changes.length - 1];
    if (autosave && prev && gitops.AUTOSAVE_SUBJECT.test(prev.subject) && Math.abs(last - c.at) <= SITTING_GAP_MS) {
      const both = uniq([...prev.people, ...names]);
      prev.people = both.slice(0, SINCE_NAMES);
      const left = Math.max(prev.more ?? 0, more, both.length - prev.people.length);
      if (left) prev.more = left;
      prev.assistants = uniq([...prev.assistants, ...via]).slice(0, SINCE_NAMES);
      prev.files = uniq([...prev.files, ...files]);
      prev.saves = (prev.saves ?? 1) + 1;
    } else changes.push({ hash: c.hash, date: c.date, subject: c.lines[0], people: names, assistants: via, files, ...(more ? { more } : {}) });
    last = c.at;
  }

  const files: SinceFile[] = [];
  let theirs = false;
  for (const f of shown) {
    // A file renamed and then deleted is listed under its first name, its
    // commits under the last one.
    const keys = uniq([f.path, now.get(f.path) ?? '', f.from ?? '', (f.from && now.get(f.from)) || '']);
    const own = keys.some((k) => mine.has(k));
    const by = keys.map((k) => touched.get(k)).filter((t) => t !== undefined);
    if (!by.length && own) continue;
    if (!by.length) by.push(...keys.map((k) => merged.get(k)).filter((t) => t !== undefined));
    if (!by.length) {
      // It differs, and no commit read says who did it: past the scan, or a
      // merge that took an older version. If every merge here is the
      // caller's, so is this.
      if (!capped && mergers.own && !mergers.others) continue;
      if (!capped && mergers.others) {
        people.add(mergers.people.names, mergers.people.more); assistants.add(mergers.assistants.names);
        by.push({ ...newTouch(''), people: mergers.people, assistants: mergers.assistants, theirs: true });
      } else by.push({ ...newTouch(''), unnamed: true, theirs: true });
    }
    theirs ||= by.some((t) => t.theirs);
    const nameless = by.some((t) => t.unnamed);
    unnamed ||= nameless;
    const who = new Names(), via = new Names();
    for (const t of by) { who.add(t.people.names, t.people.more); via.add(t.assistants.names, t.assistants.more); }
    const date = by.map((t) => t.date).filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    files.push({
      ...f, people: who.names, assistants: via.names, ...(who.more + via.more ? { more: who.more + via.more } : {}), ...(nameless ? { unnamed: true as const } : {}),
      ...(date ? { date } : {}), ...(own ? { mixed: true as const } : {}),
    });
  }
  if (!files.length) return nothing(base, head);
  // changes name a file as the list above does
  const listedAs = new Map(shown.filter((f) => f.status === 'deleted' && now.has(f.path)).map((f) => [now.get(f.path)!, f.path]));
  const listed = changes.map((c) => ({ ...c, files: uniq(c.files.map((f) => listedAs.get(f) ?? f).filter((f) => !isHiddenPath(f))) })).filter((c) => c.files.length);
  const more = people.more + assistants.more;
  return {
    state: 'ok', base, head, count: Math.max(listed.length, 1), changes: listed, people: people.names, assistants: assistants.names, ...(more ? { more } : {}), ...(unnamed ? { unnamed: true as const } : {}), ...(theirs ? {} : { maybeYours: true as const }),
    files: files.slice(0, SINCE_FILES).map((f) => ({ ...f, people: f.people.slice(0, 5), assistants: f.assistants.slice(0, 5), ...(moreOf(f) ? { more: moreOf(f) } : {}) })), fileCount: files.length, capped,
  };
}
/** One file's names beyond the five listed of each kind. */
const moreOf = (f: SinceFile): number => (f.more ?? 0) + Math.max(0, f.people.length - 5) + Math.max(0, f.assistants.length - 5);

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
  return gitops.sameGitName(me.name, p.name) && p.email === gitops.authorEmail(gitops.commitSafeName(me.name));
}

const exceptPerson = (me: Looker, seenAt: string, had: (name: string, address: string, date: string) => boolean): Whose => ({
  others: (who, date) => {
    const people = who.people.filter((p) => !isSamePerson(me, p) && !had(p.name, p.email, date));
    return people.length || who.assistants.length ? { people, assistants: who.assistants } : null;
  },
  seenAt,
});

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
  /** Messages in threads, and threads that ask for a decision; `open` of those still wait for an answer. */
  commentCounts: SinceCounts;
}

export interface SinceCounts { comments: number; decisions: number; open: number }

/** A decision is one entry: the question, or its answer once there is one. A question closed without an answer is a comment. */
export function countComments(fresh: SinceComment[], threads: Comment[]): SinceCounts {
  const waiting = new Set(threads.filter(isOpen).map((c) => c.id));
  const decided = fresh.filter((c) => c.kind === 'decision').length;
  const open = fresh.filter((c) => c.kind === 'question' && waiting.has(c.id)).length;
  return { comments: fresh.length - decided - open, decisions: decided + open, open };
}

/** Comments, replies, and decisions asked or taken after `at` that are not `mine`, newest first.
 *  What came before the caller's own last word in a thread they have read; a reply a program wrote with their token is no such word. */
export function commentsSince(threads: Comment[], at: string, mine: (by: { author: string; authorId?: string }) => boolean): SinceComment[] {
  const out: SinceComment[] = [];
  const t = Date.parse(at);
  if (Number.isNaN(t)) return out;
  const text = (s: string) => (s.length > 300 ? `${s.slice(0, 299).trimEnd()}…` : s);
  for (const c of threads) {
    const answer = c.decision?.answer;
    const read = Math.max(t, ...[...c.replies.filter((r) => !r.viaToken).map((r) => ({ at: r.createdAt, who: r })), ...(answer ? [{ at: answer.at, who: { author: answer.by, authorId: answer.byId } }] : [])]
      .filter((x) => mine(x.who)).map((x) => Date.parse(x.at)).filter((n) => !Number.isNaN(n)));
    const fresh = (iso: string) => Date.parse(iso) > read;
    const where = { id: c.id, branch: c.branch, ...(c.decision?.project ? {} : { file: c.file }) };
    // answered: the answer says the question again
    if (!mine(c) && fresh(c.createdAt) && !answer) {
      out.push({ ...where, kind: c.decision ? 'question' : 'comment', author: noEmail(c.author), at: c.createdAt, text: text(c.decision?.question ?? c.body) });
    }
    // an answer to a decision is kept as a reply too, for older releases
    for (const r of c.replies) if (!r.answer && !mine(r) && fresh(r.createdAt)) out.push({ ...where, kind: 'reply', author: noEmail(r.author), at: r.createdAt, text: text(r.body) });
    if (answer && !mine({ author: answer.by, authorId: answer.byId }) && fresh(answer.at)) out.push({ ...where, kind: 'decision', author: noEmail(answer.by), at: answer.at, text: text(`${c.decision!.question} ${answer.text}`) });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

const freshFor = (userId: string, threads: Comment[], at: string): SinceComment[] => commentsSince(threads, at, (by) => by.authorId === userId);

/**
 * For each paper on a person's Home: the counts of new comments and decisions
 * that sinceVisit gives on `branch`. Reads no git, and moves no mark. A paper
 * without a mark (never looked at) or without news is left out.
 */
export async function commentNews(userId: string, papers: Array<{ id: string; branch: string }>): Promise<Map<string, SinceCounts>> {
  const seenAt = new Map((await db().listProjectVisitsOf(userId)).map((v) => [`${v.projectId} ${v.branch}`, v.at]));
  const out = new Map<string, SinceCounts>();
  const marked = papers.flatMap((p) => { const at = seenAt.get(`${p.id} ${sinceKey(p.branch)}`); return at ? [{ ...p, at }] : []; });
  // A few datastore reads at a time: a cold cache must not open one per paper at once.
  for (let i = 0; i < marked.length; i += 8) {
    await Promise.all(marked.slice(i, i + 8).map(async (p) => {
      // comments that cannot be read must not take the list away
      const threads = await comments.newerThreadsOn(p.id, p.branch, p.at).catch(() => []);
      const counts = countComments(freshFor(userId, threads, p.at), threads);
      if (counts.comments || counts.decisions) out.set(p.id, counts);
    }));
  }
  return out;
}

export async function sinceVisit(id: string, branch: string, me: Looker): Promise<SinceVisit> {
  const asOf = new Date().toISOString();
  const mark = await db().getProjectVisit(me.id, id, sinceKey(branch));
  if (!mark) {
    const head = await gitops.branchHead(id, branch);
    if (!head) throw new Error(`invalid reference: ${branch}`);
    return { ...nothing(head, head), first: true, since: null, asOf, comments: [], commentCounts: { comments: 0, decisions: 0, open: 0 } };
  }
  const [changed, threads] = await Promise.all([changedSince(id, branch, mark.head, exceptPerson(me, mark.at, await earlierNamesHere(() => readMeta(id), me.id))), comments.threadsOn(id, branch)]);
  const fresh = freshFor(me.id, threads, mark.at);
  return { ...changed, first: false, since: mark.at, asOf, comments: fresh.slice(0, SINCE_COMMENTS), commentCounts: countComments(fresh, threads) };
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

/**
 * The person has read the assistant's commits `hashes`. Their mark moves only
 * when nothing else is new: anything by a person, without a name, or in a
 * comment keeps all of it unseen.
 */
export async function markReviewed(id: string, branch: string, me: Looker, hashes: string[]): Promise<boolean> {
  const s = await sinceVisit(id, branch, me);
  const read = new Set(hashes);
  if (s.first || s.state !== 'ok' || s.capped || s.comments.length || !s.changes.length || s.fileCount > s.files.length) return false;
  if ([s, ...s.files].some((x) => x.people.length || x.more || x.unnamed) || !s.changes.every((c) => read.has(c.hash))) return false;
  // a file no commit here accounts for (a merge that took an old version) was in no review
  const accounted = new Set(s.changes.flatMap((c) => c.files));
  if (!s.files.every((f) => accounted.has(f.path))) return false;
  return markLooked(id, branch, me.id, { head: s.head, asOf: s.asOf });
}

/**
 * For a request that replaces main's history (combining commits, taking the
 * host's version): called before it, it returns what to do after it. A person
 * with nothing unseen is not told that their own request replaced the history.
 * 'other files': the mark goes to where the two histories part, so what the
 * host's version brings is news.
 */
export async function keepMark(id: string, me: Looker | null): Promise<(result: 'same files' | 'other files') => Promise<void>> {
  const none = async () => {};
  if (!me) return none;
  try {
    const before = await sinceVisit(id, 'main', me);
    if (before.first || before.state !== 'ok' || before.count || before.comments.length) return none;
    return async (result) => {
      try {
        const tip = await gitops.branchHead(id, 'main');
        // someone's edit may have landed in between
        if (result === 'same files' && (await gitops.changedBetween(id, before.head, tip)).length) return;
        const head = result === 'same files' ? tip : await gitops.mergeBase(id, before.head, tip);
        if (head && !(await gitops.isAncestor(id, before.head, tip))) await markLooked(id, 'main', me.id, { head, asOf: before.asOf });
      } catch { /* the mark stays, and the next look says that the history was replaced */ }
    };
  } catch { return none; }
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
